import {
  clientRoot,
  ConnectionTag,
  createClient,
  view,
  type ConnectionMetadata,
  type Pagination,
  type ViewRef,
} from "@nkzw/fate";
import { describe, expect, test, vi } from "vitest";
import { createSanityTransport } from "../transport.ts";
import { toFateTypes, type AnyRecord, type SanityTypeConfig } from "../types.ts";
import { FakeClient } from "./fakeClient.ts";

type AuthorEntity = {
  __typename: "author";
  _id: string;
  _type: "author";
  name: string | null;
};

type PostEntity = {
  __typename: "post";
  _createdAt: string;
  _id: string;
  _type: "post";
  author: AuthorEntity | null;
  publishedAt: string | null;
  title: string | null;
};

type Connection<T extends { __typename: string }> = {
  items: Array<{ cursor?: string; node: T }>;
  pagination: Pagination;
};

const types: Array<SanityTypeConfig> = [
  { fields: { author: { type: "author" } }, type: "post" },
  { type: "author" },
];

const roots = {
  post: clientRoot<Array<PostEntity>, "post">("post"),
  posts: clientRoot<Connection<PostEntity>, "post">("post"),
} as const;

const post = (id: string, createdAt: string, title: string, rev = "r1"): AnyRecord => ({
  _createdAt: createdAt,
  _id: id,
  _rev: rev,
  _type: "post",
  author: null,
  publishedAt: createdAt,
  title,
});

const PostRowView = view<PostEntity>()({
  _createdAt: true,
  _id: true,
  author: { name: true },
  publishedAt: true,
  title: true,
});

const PostConnectionView = {
  args: { first: 2 },
  items: { cursor: true, node: PostRowView },
  live: { prepend: "visible" },
  pagination: { hasNext: true, hasPrevious: true, nextCursor: true, previousCursor: true },
} as const;

/**
 * Regression test for the studio suspend loop: a live entity refetch (from a
 * `client.listen` mutation event) writes the row back into the cache. The
 * root list request must still be considered fulfilled afterwards — if not,
 * every `prepareRequestForRender` re-executes the list fetch and the UI
 * suspends in a loop.
 */
describe("live entity writes keep root list requests fulfilled", () => {
  test("re-rendering after a live write does not refetch the list", async () => {
    const documents: Record<string, AnyRecord> = {
      p1: post("p1", "2026-01-03T00:00:00Z", "One"),
      p2: post("p2", "2026-01-02T00:00:00Z", "Two"),
    };

    const fake = new FakeClient((query, params) => {
      if (query.includes("_id in $__ids")) {
        return (params["__ids"] as Array<string>).map((id) => documents[id]).filter(Boolean);
      }
      if (query.includes("_id == $__id")) {
        return documents[params["__id"] as string] ?? null;
      }
      return Object.values(documents);
    });

    const fate = createClient<[typeof roots, Record<never, never>]>({
      roots,
      transport: createSanityTransport({
        client: fake.client,
        listener: { shutdownDelay: 0 },
        roots: { posts: { type: "post" } },
        types,
      }),
      types: toFateTypes(types),
    });

    const request = { posts: { list: PostConnectionView } };
    const initial = fate.prepareRequestForRender(request, undefined);
    const result = await initial.promise;
    expect(result.posts.items).toHaveLength(2);
    const listFetches = () =>
      fake.fetches.filter(({ query }) => query.includes("order(_createdAt desc")).length;
    expect(listFetches()).toBe(1);

    // A row subscribes like `useLiveView` does.
    const ref = result.posts.items[0]?.node as ViewRef<"post">;
    const unsubscribe = fate.subscribeLiveView(PostRowView, ref);

    // Remote edit: patch arrives through the shared listener, the transport
    // refetches the entity and fate writes it back.
    documents["p1"] = post("p1", "2026-01-03T00:00:00Z", "One (edited)", "r2");
    fake.lastStream.emit({
      documentId: "p1",
      resultRev: "r2",
      transition: "update",
      type: "mutation",
    });
    await vi.waitFor(() => {
      expect(fake.fetches.some(({ query }) => query.includes("_id == $__id"))).toBe(true);
    });
    // Allow the refetch write to settle.
    await new Promise((resolve) => setTimeout(resolve, 25));

    // Re-render: the request must resolve from cache without a new list fetch.
    const rerender = fate.prepareRequestForRender(request, undefined);
    await rerender.promise;
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(listFetches()).toBe(1);

    const again = fate.prepareRequestForRender(request, undefined);
    await again.promise;
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(listFetches()).toBe(1);

    unsubscribe();
  });

  test("loading the next page keeps the request fulfilled (no refetch/suspend loop)", async () => {
    const all = [
      post("p5", "2026-01-05T00:00:00Z", "Five"),
      post("p4", "2026-01-04T00:00:00Z", "Four"),
      post("p3", "2026-01-03T00:00:00Z", "Three"),
      post("p2", "2026-01-02T00:00:00Z", "Two"),
      post("p1", "2026-01-01T00:00:00Z", "One"),
    ];

    const fake = new FakeClient((query, params) => {
      if (query.includes("_id in $__ids")) {
        return all.filter((doc) =>
          (params["__ids"] as Array<string>).includes(doc["_id"] as string),
        );
      }
      // Emulate the cursor condition: return records strictly after the
      // cursor row in `_createdAt desc` order.
      const createdBefore = params["__cursor0"] as string | undefined;
      const matching = createdBefore
        ? all.filter((doc) => (doc["_createdAt"] as string) < createdBefore)
        : all;
      return matching.slice(0, 3);
    });

    const fate = createClient<[typeof roots, Record<never, never>]>({
      roots,
      transport: createSanityTransport({
        client: fake.client,
        listener: { shutdownDelay: 0 },
        roots: { posts: { type: "post" } },
        types,
      }),
      types: toFateTypes(types),
    });

    const TwoPerPageConnection = { ...PostConnectionView, args: { first: 2 } };
    const request = { posts: { list: TwoPerPageConnection } };
    const listFetches = () =>
      fake.fetches.filter(({ query }) => query.includes("order(_createdAt desc")).length;

    const result = await fate.prepareRequestForRender(request, undefined).promise;
    expect(result.posts.items.map(({ node }) => node.id)).toEqual(["p5", "p4"]);
    expect(listFetches()).toBe(1);

    // `useListView`'s loadNext: fetch the next page with `after`.
    const metadata = (result.posts as unknown as Record<symbol, ConnectionMetadata | undefined>)[
      ConnectionTag
    ];
    if (!metadata) {
      throw new Error("Expected connection metadata on the list result.");
    }
    await fate.loadConnection(PostRowView, metadata, {
      after: result.posts.pagination?.nextCursor,
      first: 2,
    });
    expect(listFetches()).toBe(2);

    // Re-renders after pagination: the merged window (pages 1+2) must still
    // count as fulfilled. A `hasPrevious: true` echo from the cursor page
    // would fail `hasConnectionPageCoverage` here and loop forever.
    for (let i = 0; i < 3; i++) {
      // eslint-disable-next-line no-await-in-loop -- sequential renders are the point
      await fate.prepareRequestForRender(request, undefined).promise;
      // eslint-disable-next-line no-await-in-loop -- sequential renders are the point
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(listFetches()).toBe(2);

    const state = fate.getRequestResult(request);
    expect(state.posts.items.map(({ node }) => node.id)).toEqual(["p5", "p4", "p3", "p2"]);
    expect(state.posts.pagination?.hasNext).toBe(true);
    expect(state.posts.pagination?.hasPrevious).toBe(false);
  });
});
