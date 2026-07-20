import { describe, expect, test, vi } from "vitest";
import { encodeCursor } from "../cursor.ts";
import { createSanityTransport } from "../transport.ts";
import type { AnyRecord, SanityTypeConfig } from "../types.ts";
import { FakeClient } from "./fakeClient.ts";

const types: Array<SanityTypeConfig> = [
  { fields: { author: { type: "author" } }, type: "post" },
  { type: "author" },
];

const post = (id: string, createdAt: string, title: string): AnyRecord => ({
  _createdAt: createdAt,
  _id: id,
  _rev: `rev-${id}`,
  _type: "post",
  title,
});

const createTransport = (handler: (query: string, params: AnyRecord) => unknown) => {
  const fake = new FakeClient(handler);
  const transport = createSanityTransport({
    client: fake.client,
    listener: { shutdownDelay: 0 },
    mutations: {
      "post.create": { kind: "create", type: "post" },
      "post.delete": { kind: "delete", type: "post" },
      "post.update": { kind: "update", type: "post" },
    },
    roots: {
      posts: { type: "post" },
      settings: { kind: "query", type: "author" },
    },
    types,
  });
  return { fake, transport };
};

describe("createSanityTransport configuration", () => {
  test("never reads through the CDN and uses the raw perspective", () => {
    const { fake } = createTransport(() => []);
    expect(fake.configs).toEqual([{ perspective: "raw", useCdn: false }]);
  });
});

describe("fetchById", () => {
  test("fetches all ids in one `_id in $__ids` query with a compiled projection", async () => {
    const records = [post("p1", "2026-01-01T00:00:00Z", "One")];
    const { fake, transport } = createTransport(() => records);

    const result = await transport.fetchById("post", ["p1", "p2"], ["title", "author.name"]);

    expect(result).toBe(records);
    expect(fake.fetches).toHaveLength(1);
    expect(fake.fetches[0]?.query).toBe(
      '*[_id in $__ids && _type == $__type] { _id, _rev, _type, "author": author->{ _id, _type, name }, title }',
    );
    expect(fake.fetches[0]?.params).toEqual({ __ids: ["p1", "p2"], __type: "post" });
  });

  test("rejects unknown types", async () => {
    const { transport } = createTransport(() => []);
    await expect(transport.fetchById("category", ["c1"], ["title"])).rejects.toThrowError(
      /Unknown entity type/,
    );
  });
});

describe("fetchList", () => {
  test("fetches pageSize + 1 with a stable compound ordering and slices the page", async () => {
    const records = [
      post("p3", "2026-01-03T00:00:00Z", "Three"),
      post("p2", "2026-01-02T00:00:00Z", "Two"),
      post("p1", "2026-01-01T00:00:00Z", "One"),
    ];
    const { fake, transport } = createTransport(() => records);

    const { items, pagination } = await transport.fetchList!("posts", ["title"], { first: 2 });

    expect(fake.fetches[0]?.query).toBe(
      "*[_type == $__type] | order(_createdAt desc, _id asc) [0...3] { _createdAt, _id, _rev, _type, title }",
    );
    expect(fake.fetches[0]?.params).toEqual({ __type: "post" });

    expect(items).toHaveLength(2);
    expect(items.map(({ node }) => (node as AnyRecord)["_id"])).toEqual(["p3", "p2"]);
    expect(items[0]?.cursor).toBe(encodeCursor(["2026-01-03T00:00:00Z", "p3"]));

    expect(pagination).toEqual({
      hasNext: true,
      hasPrevious: false,
      nextCursor: encodeCursor(["2026-01-02T00:00:00Z", "p2"]),
      previousCursor: encodeCursor(["2026-01-03T00:00:00Z", "p3"]),
    });
  });

  test("paginates forward from a cursor with the documented compound comparison", async () => {
    const records = [post("p1", "2026-01-01T00:00:00Z", "One")];
    const { fake, transport } = createTransport(() => records);

    const after = encodeCursor(["2026-01-02T00:00:00Z", "p2"]);
    const { pagination } = await transport.fetchList!("posts", ["title"], { after, first: 2 });

    expect(fake.fetches[0]?.query).toContain(
      "*[_type == $__type && ((_createdAt < $__cursor0) || (_createdAt == $__cursor0 && _id > $__cursor1))] | order(_createdAt desc, _id asc) [0...3]",
    );
    expect(fake.fetches[0]?.params).toEqual({
      __cursor0: "2026-01-02T00:00:00Z",
      __cursor1: "p2",
      __type: "post",
    });
    // Cursor pages only report their advancing edge: fate merges the response
    // into the root-list window, and a `hasPrevious` claim here would poison
    // the window's "contains the list start" coverage.
    expect(pagination).toEqual({
      hasNext: false,
      nextCursor: encodeCursor(["2026-01-01T00:00:00Z", "p1"]),
    });
  });

  test("paginates backward by inverting the ordering and restoring display order", async () => {
    // Display order is [p5, p4, p3, p2, X…]; the cursor points at X and the
    // inverted walk returns the closest rows first: [p2, p3, p4].
    const records = [
      post("p2", "2026-01-02T00:00:00Z", "Two"),
      post("p3", "2026-01-03T00:00:00Z", "Three"),
      post("p4", "2026-01-04T00:00:00Z", "Four"),
    ];
    const { fake, transport } = createTransport(() => records);

    const before = encodeCursor(["2026-01-01T00:00:00Z", "p1"]);
    const { items, pagination } = await transport.fetchList!("posts", ["title"], {
      before,
      last: 2,
    });

    expect(fake.fetches[0]?.query).toContain(
      "*[_type == $__type && ((_createdAt > $__cursor0) || (_createdAt == $__cursor0 && _id < $__cursor1))] | order(_createdAt asc, _id desc) [0...3]",
    );
    expect(items.map(({ node }) => (node as AnyRecord)["_id"])).toEqual(["p3", "p2"]);
    expect(pagination).toEqual({
      hasPrevious: true,
      previousCursor: encodeCursor(["2026-01-03T00:00:00Z", "p3"]),
    });
  });

  test("forwards non-pagination args as GROQ params and rejects reserved names", async () => {
    const { fake, transport } = createTransport(() => []);
    await transport.fetchList!("posts", ["title"], { authorId: "a1", first: 10 });
    expect(fake.fetches[0]?.params).toEqual({ __type: "post", authorId: "a1" });

    await expect(
      transport.fetchList!("posts", ["title"], { __evil: true, first: 10 }),
    ).rejects.toThrowError(/reserved/);
  });

  test("rejects unknown roots and mismatched root kinds", async () => {
    const { transport } = createTransport(() => []);
    await expect(transport.fetchList!("nope", ["title"])).rejects.toThrowError(
      /Missing root config/,
    );
    await expect(transport.fetchList!("settings", ["title"])).rejects.toThrowError(
      /not a 'list' root/,
    );
  });
});

describe("fetchQuery", () => {
  test("fetches the first matching document for query roots", async () => {
    const author = { _id: "a1", _rev: "rev-a1", _type: "author", name: "Ada" };
    const { fake, transport } = createTransport(() => author);

    const result = await transport.fetchQuery!("settings", ["name"]);

    expect(result).toBe(author);
    expect(fake.fetches[0]?.query).toBe("*[_type == $__type][0] { _id, _rev, _type, name }");
  });
});

describe("mutate", () => {
  test("update patches with `set` and fetches the selection afterwards", async () => {
    const updated = post("p1", "2026-01-01T00:00:00Z", "Updated");
    const { fake, transport } = createTransport(() => updated);

    const result = await transport.mutate!(
      "post.update" as never,
      { _id: "p1", set: { _id: "evil", title: "Updated" } } as never,
      new Set(["title"]),
    );

    expect(fake.mutationCalls).toEqual([
      {
        id: "p1",
        kind: "patch",
        options: { returnDocuments: false, visibility: "sync" },
        // System fields are stripped from the patch.
        set: { title: "Updated" },
      },
    ]);
    expect(fake.fetches[0]?.query).toBe("*[_id == $__id][0] { _id, _rev, _type, title }");
    expect(fake.fetches[0]?.params).toEqual({ __id: "p1" });
    expect(result).toBe(updated);
  });

  test("create uses the provided `_id`, stamps `_type`, and reads the document back", async () => {
    const created = post("p9", "2026-01-09T00:00:00Z", "Nine");
    const { fake, transport } = createTransport(() => created);

    const result = await transport.mutate!(
      "post.create" as never,
      { _id: "p9", title: "Nine" } as never,
      new Set(["title"]),
    );

    expect(fake.mutationCalls).toEqual([
      {
        doc: { _id: "p9", _type: "post", title: "Nine" },
        kind: "create",
        options: { visibility: "sync" },
      },
    ]);
    expect(result).toBe(created);
  });

  test("create generates a document id when none is provided", async () => {
    const { fake, transport } = createTransport(() => post("generated", "", ""));
    await transport.mutate!("post.create" as never, { title: "New" } as never, new Set());

    const call = fake.mutationCalls[0];
    expect(call?.kind).toBe("create");
    if (call?.kind === "create") {
      expect(call.doc["_id"]).toMatch(/^[0-9a-f-]{36}$/);
    }
  });

  test("delete issues a delete mutation and echoes the identity", async () => {
    const { fake, transport } = createTransport(() => null);

    const result = await transport.mutate!(
      "post.delete" as never,
      { _id: "p1" } as never,
      new Set(),
    );

    expect(fake.mutationCalls).toEqual([
      { id: "p1", kind: "delete", options: { visibility: "sync" } },
    ]);
    expect(result).toEqual({ _id: "p1", _type: "post" });
  });
});

describe("subscribeById", () => {
  test("opens one shared listener and refetches the entity on mutation events", async () => {
    const record = post("p1", "2026-01-01T00:00:00Z", "One");
    const { fake, transport } = createTransport(() => record);

    const onData = vi.fn();
    const onDelete = vi.fn();
    const unsubscribe = transport.subscribeById!("post", "p1", ["title"], undefined, {
      onData,
      onDelete,
    });

    expect(fake.streams).toHaveLength(1);
    expect(fake.lastStream.query).toBe("_type in $__types");
    expect(fake.lastStream.params).toEqual({ __types: ["post", "author"] });
    expect(fake.lastStream.options).toMatchObject({
      includeResult: false,
      visibility: "transaction",
    });

    fake.lastStream.emit({ type: "welcome" });
    fake.lastStream.emit({
      documentId: "p1",
      resultRev: "rev-p1",
      transition: "update",
      type: "mutation",
    });

    await vi.waitFor(() => expect(onData).toHaveBeenCalledTimes(1));
    expect(onData).toHaveBeenCalledWith(record, undefined);
    expect(fake.fetches[0]?.query).toBe("*[_id == $__id][0] { _id, _rev, _type, title }");

    // Events for other documents are ignored.
    fake.lastStream.emit({
      documentId: "p2",
      resultRev: "rev-p2",
      transition: "update",
      type: "mutation",
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(onData).toHaveBeenCalledTimes(1);

    // Deletions are intentionally not entity events (fate's synchronous
    // eviction crashes components still rendering the entity); they flow
    // through connection `deleteEdge` events instead.
    fake.lastStream.emit({ documentId: "p1", transition: "disappear", type: "mutation" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(onDelete).not.toHaveBeenCalled();

    unsubscribe();
    await vi.waitFor(() => expect(fake.lastStream.unsubscribed).toBe(1));
  });

  test("retries the refetch until the event revision is visible to queries", async () => {
    const stale = { ...post("p1", "2026-01-01T00:00:00Z", "Stale"), _rev: "rev-old" };
    const fresh = { ...post("p1", "2026-01-01T00:00:00Z", "Fresh"), _rev: "rev-new" };
    const responses = [stale, fresh];
    const { fake, transport } = createTransport(() => responses.shift() ?? fresh);

    const onData = vi.fn();
    const unsubscribe = transport.subscribeById!("post", "p1", ["title"], undefined, { onData });

    fake.lastStream.emit({
      documentId: "p1",
      resultRev: "rev-new",
      transition: "update",
      type: "mutation",
    });

    await vi.waitFor(() => expect(onData).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(onData).toHaveBeenNthCalledWith(1, stale, undefined);
    expect(onData).toHaveBeenNthCalledWith(2, fresh, undefined);

    unsubscribe();
  });

  test("ignores refetches that find no document (deletion owns that path)", async () => {
    const { fake, transport } = createTransport(() => null);
    const onData = vi.fn();
    const onDelete = vi.fn();
    const unsubscribe = transport.subscribeById!("post", "p1", ["title"], undefined, {
      onData,
      onDelete,
    });

    fake.lastStream.emit({
      documentId: "p1",
      resultRev: "rev-x",
      transition: "update",
      type: "mutation",
    });

    await vi.waitFor(() => expect(fake.fetches.length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(onData).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    unsubscribe();
  });
});

describe("subscribeConnection", () => {
  test("maps `appear` to prependNode after a root-scoped node fetch", async () => {
    const record = post("p9", "2026-01-09T00:00:00Z", "Nine");
    const { fake, transport } = createTransport(() => record);

    const onEvent = vi.fn();
    const unsubscribe = transport.subscribeConnection!(
      "posts",
      "post",
      undefined,
      ["title"],
      undefined,
      { onEvent },
    );

    fake.lastStream.emit({ documentId: "p9", transition: "appear", type: "mutation" });

    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledTimes(1));
    expect(fake.fetches[0]?.query).toBe(
      "*[_id == $__id && _type == $__type][0] { _createdAt, _id, _rev, _type, title }",
    );
    expect(onEvent).toHaveBeenCalledWith({
      edge: { cursor: encodeCursor(["2026-01-09T00:00:00Z", "p9"]), node: record },
      nodeType: "post",
      type: "prependNode",
    });

    unsubscribe();
  });

  test("ignores `appear` events for documents outside the root filter", async () => {
    const { fake, transport } = createTransport(() => null);
    const onEvent = vi.fn();
    const unsubscribe = transport.subscribeConnection!(
      "posts",
      "post",
      undefined,
      ["title"],
      undefined,
      { onEvent },
    );

    fake.lastStream.emit({ documentId: "a1", transition: "appear", type: "mutation" });
    await vi.waitFor(() => expect(fake.fetches).toHaveLength(1));
    expect(onEvent).not.toHaveBeenCalled();

    unsubscribe();
  });

  test("maps `disappear` to deleteEdge and `update` to nothing", async () => {
    const { fake, transport } = createTransport(() => null);
    const onEvent = vi.fn();
    const unsubscribe = transport.subscribeConnection!(
      "posts",
      "post",
      undefined,
      ["title"],
      undefined,
      { onEvent },
    );

    fake.lastStream.emit({ documentId: "p1", transition: "disappear", type: "mutation" });
    expect(onEvent).toHaveBeenCalledWith({ id: "p1", nodeType: "post", type: "deleteEdge" });

    onEvent.mockClear();
    fake.lastStream.emit({ documentId: "p1", transition: "update", type: "mutation" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(onEvent).not.toHaveBeenCalled();
    expect(fake.fetches).toHaveLength(0);

    unsubscribe();
  });

  test("invalidates the connection after a reconnect", () => {
    const { fake, transport } = createTransport(() => null);
    const onEvent = vi.fn();
    const unsubscribe = transport.subscribeConnection!(
      "posts",
      "post",
      undefined,
      ["title"],
      undefined,
      { onEvent },
    );

    fake.lastStream.emit({ type: "welcome" });
    expect(onEvent).not.toHaveBeenCalled();

    fake.lastStream.emit({ type: "welcome" });
    expect(onEvent).toHaveBeenCalledWith({ type: "invalidate" });

    unsubscribe();
  });

  test("shares a single SSE connection across subscriptions", () => {
    const { fake, transport } = createTransport(() => null);

    const first = transport.subscribeById!("post", "p1", ["title"], undefined, {
      onData: vi.fn(),
    });
    const second = transport.subscribeConnection!(
      "posts",
      "post",
      undefined,
      ["title"],
      undefined,
      {
        onEvent: vi.fn(),
      },
    );

    expect(fake.streams).toHaveLength(1);

    first();
    second();
  });
});
