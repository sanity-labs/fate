import { describe, expect, test } from "vitest";
import {
  cursorCondition,
  cursorForRecord,
  decodeCursor,
  DEFAULT_ORDER,
  encodeCursor,
  normalizeOrder,
  orderClause,
} from "../cursor.ts";

describe("normalizeOrder", () => {
  test("defaults to `_createdAt desc, _id asc`", () => {
    expect(normalizeOrder()).toEqual([
      { direction: "desc", field: "_createdAt" },
      { direction: "asc", field: "_id" },
    ]);
  });

  test("appends `_id asc` as tiebreaker when missing", () => {
    expect(normalizeOrder([{ direction: "asc", field: "publishedAt" }])).toEqual([
      { direction: "asc", field: "publishedAt" },
      { direction: "asc", field: "_id" },
    ]);
  });

  test("keeps an explicit `_id` component", () => {
    expect(normalizeOrder([{ direction: "desc", field: "_id" }])).toEqual([
      { direction: "desc", field: "_id" },
    ]);
  });

  test("rejects invalid order fields", () => {
    expect(() => normalizeOrder([{ direction: "asc", field: "_id desc, title" }])).toThrowError(
      /Invalid order field/,
    );
  });
});

describe("orderClause", () => {
  test("renders the order pipe", () => {
    expect(orderClause(DEFAULT_ORDER)).toBe("order(_createdAt desc, _id asc)");
  });

  test("inverts every component for backward pagination", () => {
    expect(orderClause(DEFAULT_ORDER, true)).toBe("order(_createdAt asc, _id desc)");
  });
});

describe("cursors", () => {
  test("round-trips order values", () => {
    const cursor = encodeCursor(["2026-07-15T20:00:00Z", "post-042"]);
    expect(decodeCursor(cursor, DEFAULT_ORDER)).toEqual(["2026-07-15T20:00:00Z", "post-042"]);
  });

  test("encodes cursors from records, resolving dotted order fields", () => {
    const order = normalizeOrder([{ direction: "asc", field: "slug.current" }]);
    expect(cursorForRecord({ _id: "p1", slug: { current: "hello" } }, order)).toBe(
      encodeCursor(["hello", "p1"]),
    );
  });

  test("rejects cursors that do not match the ordering", () => {
    expect(() => decodeCursor(encodeCursor(["only-one"]), DEFAULT_ORDER)).toThrowError(
      /does not match/,
    );
    expect(() => decodeCursor("not-base64-json", DEFAULT_ORDER)).toThrowError(/Malformed/);
  });
});

describe("cursorCondition", () => {
  const cursor = encodeCursor(["2026-07-15T20:00:00Z", "post-042"]);

  test("builds the compound `after` comparison for `_createdAt desc, _id asc`", () => {
    const { condition, params } = cursorCondition(DEFAULT_ORDER, cursor, "after");
    expect(condition).toBe(
      "((_createdAt < $__cursor0) || (_createdAt == $__cursor0 && _id > $__cursor1))",
    );
    expect(params).toEqual({
      __cursor0: "2026-07-15T20:00:00Z",
      __cursor1: "post-042",
    });
  });

  test("inverts every comparison for `before`", () => {
    const { condition } = cursorCondition(DEFAULT_ORDER, cursor, "before");
    expect(condition).toBe(
      "((_createdAt > $__cursor0) || (_createdAt == $__cursor0 && _id < $__cursor1))",
    );
  });

  test("handles single-component orderings without wrapping", () => {
    const order = normalizeOrder([{ direction: "desc", field: "_id" }]);
    const { condition } = cursorCondition(order, encodeCursor(["post-042"]), "after");
    expect(condition).toBe("_id < $__cursor0");
  });
});
