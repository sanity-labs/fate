import { describe, expect, test } from "vitest";
import { compileProjection } from "../projection.ts";
import type { SanityTypeConfig } from "../types.ts";

const types = new Map<string, SanityTypeConfig>(
  (
    [
      {
        fields: {
          author: { type: "author" },
          contributors: { listOf: "author" },
        },
        type: "post",
      },
      { type: "author" },
    ] satisfies Array<SanityTypeConfig>
  ).map((config) => [config.type, config]),
);

describe("compileProjection", () => {
  test("projects scalars sorted, with `_id` and `_type` always included", () => {
    expect(compileProjection({ select: ["title", "publishedAt"], type: "post", types })).toBe(
      "{ _id, _type, publishedAt, title }",
    );
  });

  test("skips fields fate synthesizes or the projection already includes", () => {
    expect(
      compileProjection({ select: ["__typename", "_id", "_type", "title"], type: "post", types }),
    ).toBe("{ _id, _type, title }");
  });

  test("projects nested paths into plain objects without dereferencing", () => {
    expect(compileProjection({ select: ["slug.current", "title"], type: "post", types })).toBe(
      '{ _id, _type, "slug": slug{ current }, title }',
    );
  });

  test("supports deeply nested plain objects", () => {
    expect(compileProjection({ select: ["seo.social.title"], type: "post", types })).toBe(
      '{ _id, _type, "seo": seo{ "social": social{ title } } }',
    );
  });

  test("dereferences declared reference relations", () => {
    expect(compileProjection({ select: ["author.name", "title"], type: "post", types })).toBe(
      '{ _id, _type, "author": author->{ _id, _type, name }, title }',
    );
  });

  test("dereferences reference relations selected as a leaf with base fields only", () => {
    expect(compileProjection({ select: ["author"], type: "post", types })).toBe(
      '{ _id, _type, "author": author->{ _id, _type } }',
    );
  });

  test("dereferences arrays of references", () => {
    expect(compileProjection({ select: ["contributors.name"], type: "post", types })).toBe(
      '{ _id, _type, "contributors": contributors[]->{ _id, _type, name } }',
    );
  });

  test("passes unmodeled leaf fields through as whole values", () => {
    expect(compileProjection({ select: ["body"], type: "post", types })).toBe(
      "{ _id, _type, body }",
    );
  });

  test("merges extra top-level fields into the projection", () => {
    expect(
      compileProjection({
        extraFields: ["_rev", "_createdAt"],
        select: ["title"],
        type: "post",
        types,
      }),
    ).toBe("{ _createdAt, _id, _rev, _type, title }");
  });

  test("unknown types project scalars only", () => {
    expect(compileProjection({ select: ["name"], type: "category", types })).toBe(
      "{ _id, _type, name }",
    );
  });

  test("rejects field names that are not valid identifiers", () => {
    expect(() => compileProjection({ select: ["title; *"], type: "post", types })).toThrowError(
      /Invalid field name/,
    );
    expect(() =>
      compileProjection({ select: ['author._ref = "x"'], type: "post", types }),
    ).toThrowError(/Invalid field name/);
  });
});
