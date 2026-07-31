import type { AnyRecord } from "./types.ts";

export type BatchedUpdate<Attributes extends AnyRecord> = Readonly<{
  /**
   * Commits everything buffered so far as one mutation; resolves immediately
   * when nothing is buffered. Dispatch this from a `useActionState` action so
   * flushes serialize: while one commit is in flight, further `push`es merge
   * into the next batch instead of issuing their own requests.
   */
  flush: () => Promise<{ error: Error | undefined } | null>;
  /**
   * Merges a partial `set` patch into the pending buffer. The newest value
   * per field wins, like `@sanity/mutate`'s squashing of consecutive `set`
   * operations on the same path.
   */
  push: (set: Partial<Attributes>) => void;
}>;

/**
 * Batches rapid-fire document updates (e.g. per-keystroke auto-save) into
 * single mutations.
 *
 * Callers `push` field patches synchronously at dispatch time and then
 * dispatch `flush` through a serialized action queue (`useActionState`). The
 * first flush commits right away; keystrokes that arrive while it is in
 * flight accumulate and are committed together by the next queued flush,
 * whose turn comes when the first one resolves. Sustained typing therefore
 * costs one round-trip per round-trip-time instead of one per keystroke, and
 * the document converges one round-trip after the last keystroke.
 *
 * If a commit fails, its patch is re-buffered (newer pushes win) so the next
 * flush retries it.
 */
export function createBatchedUpdate<Attributes extends AnyRecord>(
  commit: (set: Partial<Attributes>) => Promise<{ error: Error | undefined }>,
): BatchedUpdate<Attributes> {
  let buffer: Partial<Attributes> | null = null;

  return {
    async flush() {
      const pending = buffer;
      if (!pending) {
        return null;
      }
      buffer = null;

      const result = await commit(pending);
      if (result.error) {
        // Retry on the next flush; anything pushed while this commit was in
        // flight is newer and wins over the failed patch. (The cast defeats
        // TypeScript's stale `null` narrowing: `push` may have refilled the
        // buffer while the commit was awaited.)
        const laterPushes = buffer as Partial<Attributes> | null;
        buffer = laterPushes ? { ...pending, ...laterPushes } : pending;
      }
      return result;
    },
    push(set) {
      buffer = { ...buffer, ...set };
    },
  };
}
