# Working in this repository

Verify changes with:

- `pnpm test` — vitest suite for `@sanity-labs/fate`
- `pnpm typecheck` — TypeScript 7 across the adapter and the example studio
- `pnpm lint` / `pnpm format` — oxlint and oxfmt
- `pnpm dev` — the example studio on http://localhost:3333 (requires a signed-in Sanity user or a `#token=` URL)
- Migrations (from `examples/studio`, with `SANITY_AUTH_TOKEN` set): `pnpm seed`, `pnpm multiplayer`, `pnpm clear`

## Cursor Cloud specific instructions

- The VM injects `STUDIO_AUTH_TOKEN` (robot token, Editor on project `ppsg7ml5`). Use it for:
  - Browser login: open `http://localhost:<port>/#token=<STUDIO_AUTH_TOKEN>` (build the URL with `node -e "console.log('http://localhost:3333/#token=' + encodeURIComponent(process.env.STUDIO_AUTH_TOKEN))"`). Without it the studio shows "Signed out".
  - CLI/migrations and API calls: `export SANITY_AUTH_TOKEN="$STUDIO_AUTH_TOKEN"`.
- `sanity dev` picks its port from `SANITY_STUDIO_SERVER_PORT`. When iterating on code inside `node_modules` or fighting stale browser module caches, start the studio on a fresh port — vite's optimized-deps URLs (`?v=<browserHash>`) are cached immutably per origin and the hash does not change when `node_modules` content changes.
- Reset or reseed the dataset with the `clear` + `seed` migrations; `seed` is idempotent (deterministic ids `post-001`…`post-060`, `author-01`…`author-08`).

# Using fate for React applications

This guidance follows the official fate template `AGENTS.md` (linked from
[fate.technology](https://fate.technology) under "AI-Ready"), adapted for this repository. fate
builds on Async React (React 19.2): Actions, Suspense, and `use` — do not reinvent loading flags,
debouncing, or draft/reset state machines around it.

## Core Workflow

- **Define views with explicit selections:** `view<T>()({...})` objects, composed via spreads, resolved with `useView`/`useLiveView`. Keep them co-located with components (see `examples/studio/src/tool/views.ts`).
- **Resolve data via references:** Pass `ViewRef`s to downstream components, name the prop after the result data, and rename in destructuring: `const PostRow = ({ post: postRef }: { post: ViewRef<'post'> }) => { const post = useLiveView(PostRowView, postRef); ... }`.
- **Request data at screen roots:** One `useRequest` per screen root, wrapped in `Suspense` and an error boundary.
- **Prefetch with imperative requests:** `fate.request(...)` outside render is the documented preload idiom. Fire the _exact same request shape_ a target screen's `useRequest` uses (same root name, id, and view instance) on hover/focus so navigation resolves from the request cache without suspending; fate dedupes by request identity, so repeat hovers are no-ops (see the rows in `examples/studio/src/tool/DocumentList.tsx`).
- **Entity types come from typegen:** `examples/studio/src/fate/mapping.ts` derives fate entities from `sanity.types.ts`. Do not redefine entity shapes ad hoc; run `pnpm typegen` after schema changes.

## Actions & Mutations

- **Prefer `fate.actions` with `useActionState`:** `const [result, action, isPending] = useActionState(fate.actions.post.update, null)`. For custom flows, wrap `fate.mutations.*` in a custom `useActionState` async action (the pattern of fate's own `CreatePost` example).
- **Auto-save like the studio (no Save buttons, no draft state):** Inputs render the live cache value (`useLiveView`) and overlay in-flight typing with React's `useOptimistic`; see `FateTextInput`/`FateTextArea` in `examples/studio/src/tool/inputs.tsx` — `onChange` runs `startTransition(async () => { setOptimisticValue(next); await action(next); })`. No timers, no debounce, no `useState`/`useRef` drafts, no effects.
- **Batch rapid mutations with `createBatchedUpdate`:** Never issue one mutation per keystroke. Field actions `push` their `set` patch into a shared per-document batch (newest value per field wins, like `@sanity/mutate`'s squashing buffer) and dispatch one serialized `flush` action through `useActionState`; keystrokes arriving while a commit is in flight merge into the next flush. Sustained typing costs one round-trip per round-trip-time and converges one round-trip after the last keystroke. See the editors in `examples/studio/src/tool/editors.tsx`.
- **Optimistic updates by default:** Pass `optimistic` payloads matching the expected server change; fate re-renders only views selecting the changed fields and rolls back automatically on failure. With auto-save inputs this is what keeps list rows tracking the keyboard.
- **`isPending` from `useActionState` is the saving indicator.**
- **Deletions (Sanity-specific):** Do NOT pass `delete: true` in this repository. fate's synchronous cache eviction crashes components still rendering the entity (`react-fate`'s `useView` returns a fresh thenable from `getSnapshot` while a read is pending → React "Maximum update depth exceeded"; upstream issue). Deletions are reconciled through the shared listener instead: `disappear` → connection `deleteEdge` prunes rows, and unreferenced records are garbage-collected.
- **New records:** Client-generated `_id` (`crypto.randomUUID()`), `insert: 'before'` for newest-first lists, and a `view` selection so the read-back covers list rows.
- **Wrap non-action UI:** `@sanity/ui` buttons have no `action` prop; wrap dispatches in `startTransition`.

## Sanity specifics

- Entities are Sanity documents: identity is `_id`, fate type names are `_type` values, and every declared relation in the mapping is a **reference** (dereferenced with `->` by the transport). Inline objects stay plain data.
- Documents use `liveEdit: true` semantics: no drafts, no versions; mutations patch published documents directly.
- Live updates flow through one shared `client.listen` stream per transport; `useLiveView`/`useLiveListView` subscribe per entity/connection. Do not add polling.
