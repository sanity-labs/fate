# @sanity-labs/fate

An evaluation of [fate](https://fate.technology) as a data client for Sanity — pairing
[`@sanity/client`](https://github.com/sanity-io/client) with
[`@nkzw/fate`](https://github.com/nkzw-tech/fate) at the **transport level**, so stock
`react-fate` (and `vue-fate`) run against the Content Lake without forking anything.

## Packages

- [`packages/@sanity-labs/fate`](packages/@sanity-labs/fate) — `createSanityTransport`, implementing fate's public `Transport` interface:
  - **Reads**: fate's dotted selection paths compile to GROQ projections (references dereference with `->`), `fetchById` batches into one `_id in $ids` query, and `fetchList` provides stable cursor pagination over a compound ordering (`_createdAt desc, _id asc` by default).
  - **Live**: one shared, reference-counted `client.listen` SSE stream per transport — the same low-level reconciliation path Sanity Studio uses for multiplayer editing. Entity subscriptions refetch on mutation events (with revision-checked retries); connection subscriptions map `appear`/`disappear` transitions to fate's `prependNode`/`deleteEdge` live events.
  - **Mutations**: `create`/`update`/`delete` procedures over `client.mutate` with `visibility: 'sync'` write-then-read, feeding fate's optimistic updates and cache reconciliation.
- [`examples/studio`](examples/studio) — a Sanity Studio (project `ppsg7ml5`, dataset `fate`, overridable via `SANITY_STUDIO_PROJECT_ID`/`SANITY_STUDIO_DATASET`) with a custom **fate tool**: master/detail navigation for `post`/`author` documents, live lists with auto load-more pagination, and a document editor with optimistic edits. Both types use `liveEdit: true` — no drafts, no versions; mutations land directly on published documents.

## Getting started

```sh
pnpm install
pnpm dev            # sanity dev on http://localhost:3333
```

The example studio needs a signed-in Sanity user (or open the studio with
`#token=<auth token>` in the URL).

### Seeding and simulating multiplayer activity

Migrations (run with `SANITY_AUTH_TOKEN` set, from `examples/studio`):

```sh
pnpm --filter fate-example-studio seed         # 8 authors + 60 posts, deterministic ids, idempotent
pnpm --filter fate-example-studio multiplayer  # randomized patches; run several in parallel for an edit storm
pnpm --filter fate-example-studio clear        # delete all post/author documents
```

### Type generation

```sh
pnpm typegen        # sanity schema extract → schema.json, sanity typegen generate → sanity.types.ts
```

The generated `Post`/`Author` types back the fate mapping module
([`examples/studio/src/fate/mapping.ts`](examples/studio/src/fate/mapping.ts)), and
[`examples/studio/src/fate/client.ts`](examples/studio/src/fate/client.ts) is the hand-written
equivalent of what fate's Vite codegen would emit for a `sanity` transport.

## Development

```sh
pnpm test           # vitest: projection compiler, cursor pagination, transport, fate round-trip
pnpm typecheck      # TypeScript 7
pnpm lint           # oxlint
pnpm format         # oxfmt
pnpm build          # tsdown build of @sanity-labs/fate
```
