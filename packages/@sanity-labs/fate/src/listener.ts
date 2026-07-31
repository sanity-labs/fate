import type { MutationEvent, SanityClient } from "@sanity/client";
import type { AnyRecord } from "./types.ts";

export type SharedListenerEvent =
  /** The SSE connection is established. `reconnected` is true after a drop. */
  | Readonly<{ reconnected: boolean; type: "connected" }>
  | Readonly<{ error: unknown; type: "error" }>
  | Readonly<{
      documentId: string;
      resultRev: string | undefined;
      transition: "appear" | "disappear" | "update";
      type: "mutation";
    }>;

export type SharedListener = Readonly<{
  subscribe: (handler: (event: SharedListenerEvent) => void) => () => void;
}>;

/**
 * One reference-counted `client.listen` SSE stream shared by every fate
 * subscription on a transport — the same pattern as `createSharedListener`
 * in `@sanity/mutate`, without the rxjs dependency. The stream stays open for
 * `shutdownDelay` ms after the last unsubscribe so quick navigation does not
 * thrash the EventSource.
 */
export const createSharedListener = ({
  client,
  params,
  query,
  shutdownDelay = 2000,
  tag = "sanity-labs-fate",
}: {
  client: SanityClient;
  params: AnyRecord;
  query: string;
  shutdownDelay?: number;
  tag?: string;
}): SharedListener => {
  const handlers = new Set<(event: SharedListenerEvent) => void>();
  let subscription: { unsubscribe: () => void } | null = null;
  let shutdownTimer: ReturnType<typeof setTimeout> | null = null;
  let hasConnectedBefore = false;

  const emit = (event: SharedListenerEvent) => {
    // Snapshot before iterating: handlers may unsubscribe while an event is
    // being dispatched.
    const snapshot = Array.from(handlers);
    for (const handler of snapshot) {
      handler(event);
    }
  };

  const connect = () => {
    const events = client.listen(query, params, {
      effectFormat: "mendoza",
      events: ["welcome", "mutation", "reconnect"],
      includeMutations: false,
      includePreviousRevision: false,
      includeResult: false,
      tag,
      visibility: "transaction",
    });

    subscription = events.subscribe({
      error: (error: unknown) => {
        emit({ error, type: "error" });
      },
      next: (event) => {
        if (event.type === "welcome") {
          emit({ reconnected: hasConnectedBefore, type: "connected" });
          hasConnectedBefore = true;
          return;
        }

        if (event.type === "reconnect") {
          return;
        }

        if (event.type === "mutation") {
          const mutation = event as MutationEvent;
          emit({
            documentId: mutation.documentId,
            resultRev: mutation.resultRev,
            transition: mutation.transition,
            type: "mutation",
          });
        }
      },
    });
  };

  const disconnect = () => {
    subscription?.unsubscribe();
    subscription = null;
    hasConnectedBefore = false;
  };

  return {
    subscribe(handler) {
      handlers.add(handler);

      if (shutdownTimer != null) {
        clearTimeout(shutdownTimer);
        shutdownTimer = null;
      }

      if (!subscription) {
        connect();
      }

      let subscribed = true;
      return () => {
        if (!subscribed) {
          return;
        }
        subscribed = false;
        handlers.delete(handler);

        if (handlers.size === 0 && subscription) {
          shutdownTimer = setTimeout(() => {
            shutdownTimer = null;
            if (handlers.size === 0) {
              disconnect();
            }
          }, shutdownDelay);
        }
      };
    },
  };
};
