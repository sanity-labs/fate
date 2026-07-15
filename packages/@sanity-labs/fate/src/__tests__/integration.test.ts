import {
  clientRoot,
  createClient,
  mutation,
  view,
  type Pagination,
  type ViewRef,
  type ViewSelection,
} from "@nkzw/fate";
import { describe, expect, test } from "vitest";
import { createSanityTransport } from "../transport.ts";
import {
  toFateTypes,
  type AnyRecord,
  type SanityTypeConfig,
  type SanityUpdateInput,
} from "../types.ts";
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
  title: string | null;
};

type PostAttributes = { title: string | null };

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

const mutations = {
  "post.update": mutation<PostEntity, SanityUpdateInput<PostAttributes>, PostEntity>("post"),
} as const;

const documents = {
  a1: { _id: "a1", _rev: "rev-a1", _type: "author", name: "Ada" },
  p1: {
    _createdAt: "2026-01-02T00:00:00Z",
    _id: "p1",
    _rev: "rev-p1",
    _type: "post",
    author: { _id: "a1", _rev: "rev-a1", _type: "author", name: "Ada" },
    title: "One",
  },
  p2: {
    _createdAt: "2026-01-01T00:00:00Z",
    _id: "p2",
    _rev: "rev-p2",
    _type: "post",
    author: null,
    title: "Two",
  },
} satisfies Record<string, AnyRecord>;

const createFateClient = (handler: (query: string, params: AnyRecord) => unknown) => {
  const fake = new FakeClient(handler);
  const fate = createClient<[typeof roots, typeof mutations]>({
    mutations,
    roots,
    transport: createSanityTransport({
      client: fake.client,
      mutations: { "post.update": { kind: "update", type: "post" } },
      roots: { posts: { type: "post" } },
      types,
    }),
    types: toFateTypes(types),
  });
  return { fake, fate };
};

const AuthorView = view<AuthorEntity>()({ name: true });
const PostView = view<PostEntity>()({ author: AuthorView, title: true });
const PostConnectionView = {
  args: { first: 2 },
  items: { cursor: true, node: PostView },
  pagination: { hasNext: true, hasPrevious: true, nextCursor: true, previousCursor: true },
};

type FateInstance = ReturnType<typeof createFateClient>["fate"];

const readPost = (fate: FateInstance, ref: ViewRef<"post">) =>
  fate.readView<PostEntity, ViewSelection<typeof PostView>, typeof PostView>(PostView, ref).value
    .data;

const readAuthor = (fate: FateInstance, ref: ViewRef<"author">) =>
  fate.readView<AuthorEntity, ViewSelection<typeof AuthorView>, typeof AuthorView>(AuthorView, ref)
    .value.data;

describe("fate round-trip through the Sanity transport", () => {
  test("normalizes list results into refs, entities, and pagination state", async () => {
    const { fake, fate } = createFateClient((query) => {
      if (query.includes("_id in $__ids")) {
        return [documents.p1, documents.p2];
      }
      return [documents.p1, documents.p2];
    });

    const { posts } = await fate.request({ posts: { list: PostConnectionView } });

    expect(posts.items).toHaveLength(2);
    const [first, second] = posts.items;
    expect(first?.node).toMatchObject({ __typename: "post", id: "p1" });
    expect(second?.node).toMatchObject({ __typename: "post", id: "p2" });
    expect(posts.pagination?.hasNext).toBe(false);

    // The dereferenced author was normalized as its own entity: reading the
    // post view resolves `author` through the cache, including the nested
    // masked author data.
    const postData = readPost(fate, first?.node as ViewRef<"post">);
    expect(postData.title).toBe("One");
    expect(postData.author).toMatchObject({ __typename: "author", id: "a1" });

    const authorData = readAuthor(fate, postData.author as unknown as ViewRef<"author">);
    expect(authorData.name).toBe("Ada");

    // One list query; entity identity came from `_id` via `toFateTypes`.
    expect(fake.fetches[0]?.query).toContain("*[_type == $__type]");
  });

  test("mutations execute through the transport and reconcile the cache", async () => {
    const updated = {
      ...documents.p1,
      _rev: "rev-p1-2",
      title: "One, edited",
    };
    const { fake, fate } = createFateClient((query) => {
      if (query.includes("_id == $__id")) {
        return updated;
      }
      return [documents.p1, documents.p2];
    });

    const { posts } = await fate.request({ posts: { list: PostConnectionView } });
    const ref = posts.items[0]?.node as ViewRef<"post">;

    const result = await fate.mutations.post.update({
      input: { _id: "p1", set: { title: "One, edited" } },
      optimistic: { _id: "p1", title: "One, edited" },
    });

    expect(result.error).toBeUndefined();
    expect((result.result as PostEntity | undefined)?.title).toBe("One, edited");

    const patchCall = fake.mutationCalls[0];
    expect(patchCall).toMatchObject({ id: "p1", kind: "patch", set: { title: "One, edited" } });

    const postData = readPost(fate, ref);
    expect(postData.title).toBe("One, edited");
  });
});
