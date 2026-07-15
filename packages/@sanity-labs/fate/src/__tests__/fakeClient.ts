import type { SanityClient } from "@sanity/client";
import type { AnyRecord } from "../types.ts";

export type FetchCall = { options: AnyRecord | undefined; params: AnyRecord; query: string };
export type MutationCall =
  | { doc: AnyRecord; kind: "create"; options: AnyRecord | undefined }
  | { id: string; kind: "delete"; options: AnyRecord | undefined }
  | { id: string; kind: "patch"; options: AnyRecord | undefined; set: AnyRecord };

type ListenObserver = {
  error?: (error: unknown) => void;
  next?: (event: AnyRecord) => void;
};

export class FakeListenStream {
  observers = new Set<ListenObserver>();
  unsubscribed = 0;
  readonly query: string;
  readonly params: AnyRecord;
  readonly options: AnyRecord;

  constructor(query: string, params: AnyRecord, options: AnyRecord) {
    this.query = query;
    this.params = params;
    this.options = options;
  }

  emit(event: AnyRecord) {
    const snapshot = Array.from(this.observers);
    for (const observer of snapshot) {
      observer.next?.(event);
    }
  }

  subscribe(observer: ListenObserver) {
    this.observers.add(observer);
    return {
      unsubscribe: () => {
        this.observers.delete(observer);
        this.unsubscribed += 1;
      },
    };
  }
}

/**
 * Minimal in-memory stand-in for `@sanity/client` capturing every query and
 * mutation the transport issues. Responses come from the provided handler.
 */
export class FakeClient {
  configs: Array<AnyRecord> = [];
  fetches: Array<FetchCall> = [];
  mutationCalls: Array<MutationCall> = [];
  streams: Array<FakeListenStream> = [];

  private readonly handler: (query: string, params: AnyRecord) => unknown;

  constructor(handler: (query: string, params: AnyRecord) => unknown) {
    this.handler = handler;
  }

  get client(): SanityClient {
    return this as unknown as SanityClient;
  }

  get lastStream(): FakeListenStream {
    const stream = this.streams.at(-1);
    if (!stream) {
      throw new Error("FakeClient: no listen stream was opened.");
    }
    return stream;
  }

  withConfig(config: AnyRecord) {
    this.configs.push(config);
    return this;
  }

  fetch(query: string, params: AnyRecord, options?: AnyRecord) {
    this.fetches.push({ options, params, query });
    return Promise.resolve(this.handler(query, params));
  }

  create(doc: AnyRecord, options?: AnyRecord) {
    this.mutationCalls.push({ doc, kind: "create", options });
    return Promise.resolve(doc);
  }

  delete(id: string, options?: AnyRecord) {
    this.mutationCalls.push({ id, kind: "delete", options });
    return Promise.resolve({ documentIds: [id] });
  }

  patch(id: string) {
    const calls = this.mutationCalls;
    return {
      set(set: AnyRecord) {
        return {
          commit(options?: AnyRecord) {
            calls.push({ id, kind: "patch", options, set });
            return Promise.resolve(undefined);
          },
        };
      },
    };
  }

  listen(query: string, params: AnyRecord, options: AnyRecord) {
    const stream = new FakeListenStream(query, params, options);
    this.streams.push(stream);
    return stream;
  }
}
