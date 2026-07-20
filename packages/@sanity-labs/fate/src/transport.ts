import type { Pagination, Transport } from "@nkzw/fate";
import {
  cursorCondition,
  cursorForRecord,
  normalizeOrder,
  orderClause,
  type NormalizedOrdering,
} from "./cursor.ts";
import { createSharedListener, type SharedListener } from "./listener.ts";
import { compileProjection } from "./projection.ts";
import type {
  AnyRecord,
  SanityDocumentLike,
  SanityMutationConfig,
  SanityRootConfig,
  SanityTransportOptions,
  SanityTypeConfig,
} from "./types.ts";

type MutationShape = { input: unknown; output: unknown };
type TransportMutations = Record<string, MutationShape>;
type EmptyTransportMutations = Record<never, MutationShape>;

const PAGINATION_ARG_KEYS = new Set(["after", "before", "cursor", "first", "last"]);
const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_PAGE_SIZE = 500;
/**
 * The listener runs with `visibility: 'transaction'`, so a mutation event can
 * arrive moments before its transaction is visible to queries. Refetches that
 * come back with a `_rev` older than the event retry on this schedule.
 */
const REFETCH_RETRY_LIMIT = 3;
const REFETCH_RETRY_DELAY = 250;

const isRecord = (value: unknown): value is AnyRecord =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const randomDocumentId = (): string => crypto.randomUUID();

const toParams = (args: AnyRecord | undefined): AnyRecord => {
  const params: AnyRecord = {};
  if (!args) {
    return params;
  }

  for (const [key, value] of Object.entries(args)) {
    if (PAGINATION_ARG_KEYS.has(key) || value === undefined) {
      continue;
    }
    if (!PARAM_NAME.test(key) || key.startsWith("__")) {
      throw new Error(
        `@sanity-labs/fate: Invalid argument name '${key}'. Argument names are used as GROQ params and the '__' prefix is reserved.`,
      );
    }
    params[key] = value;
  }

  return params;
};

export function createSanityTransport<
  Mutations extends TransportMutations = EmptyTransportMutations,
>({
  client: configuredClient,
  listener: listenerOptions,
  mutations,
  roots,
  types,
}: SanityTransportOptions): Transport<Mutations> {
  // The transport is the write-then-read path for mutations and live
  // refetches, so it must never read from the CDN. `raw` skips perspective
  // overlays entirely: with `liveEdit: true` documents there is exactly one
  // (published) version of every document.
  const client = configuredClient.withConfig({ perspective: "raw", useCdn: false });
  const typesMap = new Map<string, SanityTypeConfig>(types.map((config) => [config.type, config]));

  const getRoot = (name: string, kind: "list" | "query"): SanityRootConfig => {
    const root = roots?.[name];
    if (!root) {
      throw new Error(`@sanity-labs/fate: Missing root config for '${name}'.`);
    }
    if ((root.kind ?? "list") !== kind) {
      throw new Error(`@sanity-labs/fate: Root '${name}' is not a '${kind}' root.`);
    }
    if (!typesMap.has(root.type)) {
      throw new Error(`@sanity-labs/fate: Root '${name}' references unknown type '${root.type}'.`);
    }
    return root;
  };

  const getMutation = (name: string): SanityMutationConfig => {
    const config = mutations?.[name];
    if (!config) {
      throw new Error(`@sanity-labs/fate: Missing mutation config for '${name}'.`);
    }
    if (!typesMap.has(config.type)) {
      throw new Error(
        `@sanity-labs/fate: Mutation '${name}' references unknown type '${config.type}'.`,
      );
    }
    return config;
  };

  const projectionFor = (
    type: string,
    select: Iterable<string>,
    order?: NormalizedOrdering,
  ): string =>
    compileProjection({
      select: new Set([...select, "_rev", ...(order?.map(({ field }) => field) ?? [])]),
      type,
      types: typesMap,
    });

  const rootConditions = (
    root: SanityRootConfig,
  ): { conditions: Array<string>; params: AnyRecord } => ({
    conditions: ["_type == $__type", ...(root.filter ? [`(${root.filter})`] : [])],
    params: { __type: root.type, ...toParams(root.params) },
  });

  const fetchDocument = async (
    id: string,
    projection: string,
    tag: string,
  ): Promise<SanityDocumentLike | null> =>
    await client.fetch<SanityDocumentLike | null>(
      `*[_id == $__id][0] ${projection}`,
      { __id: id },
      { tag },
    );

  // One SSE connection per transport, shared by every entity and connection
  // subscription, established lazily on the first live subscription.
  let sharedListener: SharedListener | null = null;
  const getListener = (): SharedListener => {
    sharedListener ??= createSharedListener({
      client,
      params: { __types: [...typesMap.keys()] },
      query: "_type in $__types",
      ...listenerOptions,
    });
    return sharedListener;
  };

  const transport: Transport<Mutations> = {
    async fetchById(type, ids, select) {
      if (!typesMap.has(type)) {
        throw new Error(`@sanity-labs/fate: Unknown entity type '${type}'.`);
      }

      // The `_type` guard keeps ids that belong to other types (e.g. from a
      // hand-edited URL) out of fate's cache for this type.
      return await client.fetch<Array<unknown>>(
        `*[_id in $__ids && _type == $__type] ${projectionFor(type, select)}`,
        { __ids: ids.map(String), __type: type },
        { tag: "fate.by-id" },
      );
    },

    async fetchList(procedure, select, args = {}) {
      const root = getRoot(procedure, "list");
      const order = normalizeOrder(root.order);

      const first = typeof args["first"] === "number" ? args["first"] : undefined;
      const last = typeof args["last"] === "number" ? args["last"] : undefined;
      const after = typeof args["after"] === "string" ? args["after"] : undefined;
      const before = typeof args["before"] === "string" ? args["before"] : undefined;

      const backward = before != null || (last != null && after == null);
      const pageSize = (backward ? (last ?? first) : (first ?? last)) ?? root.defaultPageSize ?? 20;
      if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
        throw new Error(
          `@sanity-labs/fate: Page size must be an integer between 1 and ${MAX_PAGE_SIZE}, received '${pageSize}'.`,
        );
      }

      const { conditions, params } = rootConditions(root);
      Object.assign(params, toParams(args));

      const cursor = backward ? before : after;
      if (cursor != null) {
        const comparison = cursorCondition(order, cursor, backward ? "before" : "after");
        conditions.push(comparison.condition);
        Object.assign(params, comparison.params);
      }

      const query = `*[${conditions.join(" && ")}] | ${orderClause(order, backward)} [0...${pageSize + 1}] ${projectionFor(root.type, select, order)}`;
      const fetched = await client.fetch<Array<SanityDocumentLike>>(query, params, {
        tag: "fate.list",
      });

      const hasExtraRecord = fetched.length > pageSize;
      // Backward pages are fetched with the ordering inverted (closest row to
      // the cursor first), so restore display order and trim the extra record
      // from the far edge.
      const records = backward
        ? fetched.slice(0, pageSize).toReversed()
        : fetched.slice(0, pageSize);

      const items = records.map((record) => ({
        cursor: cursorForRecord(record, order),
        node: record as unknown,
      }));

      // Cursor pages only report their own edge. fate merges each response's
      // pagination into the shared root-list window (`mergeListState` lets the
      // newest response win), so if an `after` page also claimed
      // `hasPrevious: true`, the merged window would look like its start was
      // never loaded and `hasConnectionPageCoverage` would fail — putting
      // every `useRequest` for the list into a refetch/suspend loop. Omitted
      // fields fall back to the window's existing values during the merge.
      const pagination = (
        cursor == null
          ? {
              hasNext: backward ? false : hasExtraRecord,
              hasPrevious: backward ? hasExtraRecord : false,
              nextCursor: items.at(-1)?.cursor,
              previousCursor: items[0]?.cursor,
            }
          : backward
            ? { hasPrevious: hasExtraRecord, previousCursor: items[0]?.cursor }
            : { hasNext: hasExtraRecord, nextCursor: items.at(-1)?.cursor }
      ) as Pagination;

      return { items, pagination };
    },

    async fetchQuery(procedure, select) {
      const root = getRoot(procedure, "query");
      const { conditions, params } = rootConditions(root);

      return await client.fetch<unknown>(
        `*[${conditions.join(" && ")}][0] ${projectionFor(root.type, select)}`,
        params,
        { tag: "fate.query" },
      );
    },

    subscribeById(type, id, select, _args, handlers) {
      if (!typesMap.has(type)) {
        throw new Error(`@sanity-labs/fate: Unknown entity type '${type}'.`);
      }

      const documentId = String(id);
      const projection = projectionFor(type, select);

      let disposed = false;
      let inFlight = false;
      let dirty = false;
      let attempts = 0;
      let latestEventRev: string | undefined;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const refetch = async () => {
        if (disposed) {
          return;
        }
        if (inFlight) {
          dirty = true;
          return;
        }

        inFlight = true;
        try {
          const record = await fetchDocument(documentId, projection, "fate.live-entity");
          if (disposed) {
            return;
          }

          if (!record) {
            // Deleted between the event and the refetch; the `disappear`
            // handler below owns deletions.
            return;
          }

          handlers.onData(record, undefined);

          if (latestEventRev && record._rev !== latestEventRev && attempts < REFETCH_RETRY_LIMIT) {
            attempts += 1;
            timer = setTimeout(() => void refetch(), REFETCH_RETRY_DELAY * attempts);
          } else {
            attempts = 0;
          }
        } catch (error) {
          if (!disposed) {
            handlers.onError?.(error);
          }
        } finally {
          inFlight = false;
          if (dirty && !disposed) {
            dirty = false;
            void refetch();
          }
        }
      };

      const release = getListener().subscribe((event) => {
        if (event.type === "error") {
          handlers.onError?.(event.error);
          return;
        }

        if (event.type === "connected") {
          if (event.reconnected) {
            attempts = 0;
            void refetch();
          }
          return;
        }

        if (event.documentId !== documentId) {
          return;
        }

        if (event.transition === "disappear") {
          // Intentionally NOT `handlers.onDelete`: fate evicts the record
          // synchronously, and components still rendering it (list rows one
          // deferred render behind, or an open editor) would re-read missing
          // data. `react-fate`'s `useView` returns a fresh promise from every
          // `getSnapshot` call while such a read is pending, which loops the
          // render into React's "Maximum update depth exceeded" error
          // (upstream issue). Deletions instead flow through the connection
          // `deleteEdge` event: rows unmount via list pruning and the record
          // is garbage-collected by fate once released.
          return;
        }

        latestEventRev = event.resultRev;
        attempts = 0;
        void refetch();
      });

      return () => {
        disposed = true;
        if (timer != null) {
          clearTimeout(timer);
        }
        release();
      };
    },

    subscribeConnection(procedure, type, args, select, _selectionArgs, handlers) {
      const root = getRoot(procedure, "list");
      const order = normalizeOrder(root.order);
      const projection = projectionFor(root.type, select, order);
      const { conditions, params } = rootConditions(root);
      Object.assign(params, toParams(args));
      const nodeQuery = `*[_id == $__id && ${conditions.join(" && ")}][0] ${projection}`;

      let disposed = false;

      const fetchNode = async (documentId: string) => {
        try {
          const record = await client.fetch<SanityDocumentLike | null>(
            nodeQuery,
            { ...params, __id: documentId },
            { tag: "fate.live-connection" },
          );
          if (disposed || !record) {
            // The document does not match this root's type or filter.
            return;
          }

          handlers.onEvent({
            edge: { cursor: cursorForRecord(record, order), node: record },
            nodeType: type,
            type: "prependNode",
          });
        } catch (error) {
          if (!disposed) {
            handlers.onError?.(error);
          }
        }
      };

      const release = getListener().subscribe((event) => {
        if (event.type === "error") {
          handlers.onError?.(event.error);
          return;
        }

        if (event.type === "connected") {
          if (event.reconnected) {
            // Events may have been missed while disconnected; ask fate to
            // refetch the connection.
            handlers.onEvent({ type: "invalidate" });
          }
          return;
        }

        if (event.transition === "appear") {
          void fetchNode(event.documentId);
          return;
        }

        if (event.transition === "disappear") {
          // Deletions do not reveal the document's `_type`; emitting for every
          // connection is safe because fate only removes ids present in the
          // matching list.
          handlers.onEvent({ id: event.documentId, nodeType: type, type: "deleteEdge" });
        }

        // `update` transitions are intentionally not connection events: row
        // content stays live through entity-level `subscribeById`
        // subscriptions, and membership cannot change for `_type`-filtered
        // roots with `liveEdit: true` documents.
      });

      return () => {
        disposed = true;
        release();
      };
    },
  };

  transport.mutate = async (procedure, input, select) => {
    const config = getMutation(procedure);
    const inputRecord: AnyRecord = isRecord(input) ? input : {};
    // fate merges request args into `input.args`; Sanity mutations have no
    // per-field args, so drop them.
    const { args: _args, ...attributes } = inputRecord;
    const projection = projectionFor(config.type, select);

    const readBack = async (id: string): Promise<SanityDocumentLike> => {
      const record = await fetchDocument(id, projection, "fate.mutate");
      if (!record) {
        throw new Error(
          `@sanity-labs/fate: Document '${id}' not found after '${procedure}' mutation.`,
        );
      }
      return record;
    };

    if (config.kind === "update") {
      const { _id, set } = attributes as { _id?: unknown; set?: unknown };
      if (typeof _id !== "string" || _id.length === 0) {
        throw new Error(`@sanity-labs/fate: Mutation '${procedure}' requires an '_id'.`);
      }
      if (!isRecord(set)) {
        throw new Error(`@sanity-labs/fate: Mutation '${procedure}' requires a 'set' patch.`);
      }

      const { _createdAt, _id: _setId, _rev, _type, _updatedAt, ...patch } = set;
      // `visibility: 'sync'` guarantees the transaction is visible to the
      // read-back query below (write-then-read on the same client).
      await client.patch(_id).set(patch).commit({ returnDocuments: false, visibility: "sync" });
      return (await readBack(_id)) as never;
    }

    if (config.kind === "create") {
      const { _createdAt, _id, _rev, _type, _updatedAt, ...rest } = attributes;
      const documentId = typeof _id === "string" && _id.length > 0 ? _id : randomDocumentId();
      await client.create({ ...rest, _id: documentId, _type: config.type }, { visibility: "sync" });
      return (await readBack(documentId)) as never;
    }

    const { _id } = attributes as { _id?: unknown };
    if (typeof _id !== "string" || _id.length === 0) {
      throw new Error(`@sanity-labs/fate: Mutation '${procedure}' requires an '_id'.`);
    }
    await client.delete(_id, { visibility: "sync" });
    return { _id, _type: config.type } as never;
  };

  return transport;
}
