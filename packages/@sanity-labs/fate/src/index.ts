/**
 * Sanity Content Lake transport for fate.
 *
 * Pairs `@sanity/client` with `@nkzw/fate` at the transport level, so stock
 * `react-fate` (and `vue-fate`) hooks work against GROQ queries, Content Lake
 * mutations, and `client.listen` live events — no fork required.
 *
 * @example
 * import { createSanityTransport, toFateTypes } from '@sanity-labs/fate';
 *
 * @module @sanity-labs/fate
 */

export { createSanityTransport } from "./transport.ts";
export { createBatchedUpdate } from "./batch.ts";
export type { BatchedUpdate } from "./batch.ts";
export { toFateTypes } from "./types.ts";
export type {
  SanityCreateInput,
  SanityDeleteInput,
  SanityDeleteResult,
  SanityDocumentLike,
  SanityListenerOptions,
  SanityMutationConfig,
  SanityOrdering,
  SanityRelation,
  SanityRootConfig,
  SanityTransportOptions,
  SanityTypeConfig,
  SanityUpdateInput,
} from "./types.ts";

export { compileProjection, buildSelectionTree } from "./projection.ts";
export {
  cursorCondition,
  cursorForRecord,
  decodeCursor,
  DEFAULT_ORDER,
  encodeCursor,
  normalizeOrder,
  orderClause,
} from "./cursor.ts";
export { createSharedListener } from "./listener.ts";
export type { SharedListener, SharedListenerEvent } from "./listener.ts";
