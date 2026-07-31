import type { TypeConfig } from "@nkzw/fate";
import type { SanityClient } from "@sanity/client";

export type AnyRecord = Record<string, unknown>;

/**
 * Minimal shape of a Sanity document as seen by the transport. Every
 * projection compiled by this package selects `_id` and `_type`, and
 * top-level projections additionally select `_rev`.
 */
export type SanityDocumentLike = {
  _id: string;
  _rev?: string;
  _type: string;
} & AnyRecord;

/**
 * Relation descriptor for a Sanity **reference** field, mirroring fate's
 * `RelationDescriptor` object forms:
 *
 * - `{ type: 'author' }` — a single reference, dereferenced as `field->{...}`.
 * - `{ listOf: 'author' }` — an array of references, dereferenced as `field[]->{...}`.
 *
 * Inline objects (and Portable Text) are intentionally *not* declared as
 * relations: fate's `{type}/{listOf}` descriptors don't distinguish references
 * from inline objects, so in a Sanity mapping every declared relation is a
 * reference by construction, and undeclared fields pass through as plain data.
 */
export type SanityRelation = { listOf: string } | { type: string };

/**
 * Configuration for one Sanity document type exposed to fate. The Sanity
 * `_type` value doubles as the fate entity type name.
 */
export type SanityTypeConfig = {
  /** Reference fields on this document type. See {@link SanityRelation}. */
  fields?: Record<string, SanityRelation>;
  /** The Sanity `_type` value, used as the fate entity type name. */
  type: string;
};

export type SanityOrderDirection = "asc" | "desc";

/**
 * A stable compound ordering for cursor pagination. `_id asc` is appended as
 * a tiebreaker when not explicitly included, so cursors always resolve to a
 * unique position. Order fields must be non-null on every document — Sanity
 * system fields (`_createdAt`, `_updatedAt`, `_id`) are always safe.
 */
export type SanityOrdering = ReadonlyArray<{
  direction: SanityOrderDirection;
  field: string;
}>;

/**
 * Configuration for a fate root (a named entry point used by
 * `fetchList`/`fetchQuery` and live connection subscriptions).
 */
export type SanityRootConfig = {
  /** Page size used when a request specifies neither `first` nor `last`. Defaults to 20. */
  defaultPageSize?: number;
  /** Extra GROQ filter ANDed with the `_type` filter, e.g. `defined(publishedAt)`. */
  filter?: string;
  /** `list` roots serve `fetchList`; `query` roots serve `fetchQuery`. Defaults to `list`. */
  kind?: "list" | "query";
  /** Ordering for cursor pagination. Defaults to `_createdAt desc, _id asc`. */
  order?: SanityOrdering;
  /** Params referenced by `filter`. */
  params?: AnyRecord;
  /** The Sanity `_type` of documents returned by this root. */
  type: string;
};

/**
 * Mutation procedures map onto the three Content Lake operations the eval
 * needs. All of them operate directly on published documents (`liveEdit`
 * semantics): no drafts, no versions.
 */
export type SanityMutationConfig = {
  kind: "create" | "delete" | "update";
  type: string;
};

/** Input for a `create` mutation: document attributes plus an optional client-generated `_id`. */
export type SanityCreateInput<Attributes extends AnyRecord = AnyRecord> = Partial<Attributes> & {
  _id?: string;
};

/** Input for an `update` mutation: the document `_id` and a `set` patch. */
export type SanityUpdateInput<Attributes extends AnyRecord = AnyRecord> = {
  _id: string;
  set: Partial<Attributes>;
};

/** Input for a `delete` mutation. */
export type SanityDeleteInput = { _id: string };

/** Result of a `delete` mutation. */
export type SanityDeleteResult = { _id: string; _type: string };

export type SanityListenerOptions = {
  /**
   * How long (ms) the shared `client.listen` EventSource stays open after the
   * last subscriber unsubscribes. Defaults to 2000.
   */
  shutdownDelay?: number;
  /** Request tag for the listener connection. Defaults to `sanity-labs-fate`. */
  tag?: string;
};

export type SanityTransportOptions = {
  /**
   * An authenticated `@sanity/client`. Inside Sanity Studio, derive it from
   * `useClient({apiVersion})`. The transport disables CDN reads itself so
   * mutation read-back and live refetches are never stale.
   */
  client: SanityClient;
  listener?: SanityListenerOptions;
  /** Runtime mutation configs, keyed by fate mutation procedure name (e.g. `post.update`). */
  mutations?: Record<string, SanityMutationConfig>;
  /** Root configs keyed by fate root name (e.g. `posts`). */
  roots?: Record<string, SanityRootConfig>;
  /** All document types exposed to fate. */
  types: ReadonlyArray<SanityTypeConfig>;
};

/**
 * Converts the Sanity type configs into fate `TypeConfig`s with Sanity entity
 * identity (`getId` reads `_id`). Pass the result to fate's `createClient`.
 */
export function toFateTypes(types: ReadonlyArray<SanityTypeConfig>): Array<TypeConfig> {
  return types.map((config) => ({
    fields: config.fields,
    getId,
    type: config.type,
  }));
}

const getId = (record: unknown): string => {
  const id =
    record && typeof record === "object" && "_id" in record
      ? (record as { _id: unknown })._id
      : undefined;
  if (typeof id !== "string" || id.length === 0) {
    throw new Error(`@sanity-labs/fate: Expected record to have a non-empty '_id'.`);
  }
  return id;
};
