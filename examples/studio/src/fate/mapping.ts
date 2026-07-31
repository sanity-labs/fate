/**
 * The Sanity ↔ fate mapping module: entity types derived from the typegen
 * output (`sanity.types.ts`), plus the type/root/mutation configs shared by
 * the transport and the typed fate client. This file is the single source of
 * truth a future codegen step would emit from `schema.json`.
 */
import type { SanityMutationConfig, SanityRootConfig, SanityTypeConfig } from "@sanity-labs/fate";
import type { Pagination } from "react-fate";
import type { Author, AuthorReference, Post } from "../../sanity.types.ts";

/**
 * fate entities carry `__typename` (the Sanity `_type` value) and replace
 * reference fields with the dereferenced entity, which is how the transport's
 * GROQ projections (`author->{...}`) return them.
 */
export type AuthorEntity = Author & { __typename: "author" };

export type PostEntity = Omit<Post, "author"> & {
  __typename: "post";
  author: AuthorEntity | null;
};

/** Fields writable through mutations (system fields are managed by Content Lake). */
export type AuthorAttributes = Pick<Author, "bio" | "name">;
export type PostAttributes = Pick<Post, "body" | "publishedAt" | "slug" | "title"> & {
  author?: AuthorReference | null;
};

/** Shape of fate list roots served by the transport's cursor pagination. */
export type SanityConnection<T extends { __typename: string }> = {
  items: Array<{ cursor?: string; node: T }>;
  pagination: Pagination;
};

export const sanityTypes = [
  { fields: { author: { type: "author" } }, type: "post" },
  { type: "author" },
] as const satisfies ReadonlyArray<SanityTypeConfig>;

export const sanityRoots = {
  authors: { type: "author" },
  posts: { type: "post" },
} as const satisfies Record<string, SanityRootConfig>;

export const sanityMutations = {
  "author.create": { kind: "create", type: "author" },
  "author.delete": { kind: "delete", type: "author" },
  "author.update": { kind: "update", type: "author" },
  "post.create": { kind: "create", type: "post" },
  "post.delete": { kind: "delete", type: "post" },
  "post.update": { kind: "update", type: "post" },
} as const satisfies Record<string, SanityMutationConfig>;
