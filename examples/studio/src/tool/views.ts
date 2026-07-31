import { view } from "react-fate";
import type { AuthorEntity, PostEntity } from "../fate/mapping.ts";

/**
 * fate views for the studio tool. Row views power the master lists, edit
 * views power the detail pane, and the connection views define pagination
 * (20 per page) plus the live policy: `prepend: 'visible'` inserts documents
 * that appear remotely straight into the visible list.
 */

export const PostRowView = view<PostEntity>()({
  _createdAt: true,
  _id: true,
  author: { name: true },
  publishedAt: true,
  title: true,
});

export const AuthorRowView = view<AuthorEntity>()({
  _createdAt: true,
  _id: true,
  bio: true,
  name: true,
});

export const PostConnectionView = {
  args: { first: 20 },
  items: { cursor: true, node: PostRowView },
  live: { prepend: "visible" },
  pagination: { hasNext: true, hasPrevious: true, nextCursor: true, previousCursor: true },
} as const;

export const AuthorConnectionView = {
  args: { first: 20 },
  items: { cursor: true, node: AuthorRowView },
  live: { prepend: "visible" },
  pagination: { hasNext: true, hasPrevious: true, nextCursor: true, previousCursor: true },
} as const;

export const PostEditView = view<PostEntity>()({
  _createdAt: true,
  _id: true,
  _updatedAt: true,
  author: { _id: true, name: true },
  body: true,
  publishedAt: true,
  slug: { current: true },
  title: true,
});

export const AuthorEditView = view<AuthorEntity>()({
  _createdAt: true,
  _id: true,
  _updatedAt: true,
  bio: true,
  name: true,
});

/** Small connection used by the post editor's author picker. */
export const AuthorPickerView = view<AuthorEntity>()({ _id: true, name: true });
export const AuthorPickerConnectionView = {
  args: { first: 100 },
  items: { cursor: true, node: AuthorPickerView },
  pagination: { hasNext: true, nextCursor: true },
} as const;
