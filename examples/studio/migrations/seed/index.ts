import { createIfNotExists, defineMigration } from "sanity/migrate";

export const AUTHOR_COUNT = 8;
export const POST_COUNT = 60;

const pad = (value: number, width: number) => String(value).padStart(width, "0");

export const authorId = (index: number) => `author-${pad(index, 2)}`;
export const postId = (index: number) => `post-${pad(index, 3)}`;

const AUTHOR_NAMES = [
  "Ada Lovelace",
  "Grace Hopper",
  "Katherine Johnson",
  "Margaret Hamilton",
  "Annie Easley",
  "Mary Jackson",
  "Dorothy Vaughan",
  "Radia Perlman",
];

const ADJECTIVES = ["Structured", "Composable", "Live", "Optimistic", "Normalized", "Declarative"];
const NOUNS = ["Content", "Queries", "Documents", "Editing", "Pagination", "Reconciliation"];

/**
 * Deterministic `_createdAt` timestamps spaced seven minutes apart keep the
 * `_createdAt desc, _id asc` cursor ordering stable across seed runs.
 */
const createdAt = (index: number) =>
  new Date(Date.parse("2026-01-01T00:00:00Z") + index * 7 * 60 * 1000).toISOString();

export const postTitle = (index: number) =>
  `Post ${pad(index, 3)} — ${ADJECTIVES[index % ADJECTIVES.length]} ${NOUNS[index % NOUNS.length]}`;

/**
 * Seeds the dataset with a deterministic batch of authors and posts.
 * `createIfNotExists` keeps re-runs idempotent: existing documents (and any
 * edits made through the fate tool) are left untouched.
 */
export default defineMigration({
  documentTypes: ["post", "author"],
  async *migrate() {
    for (let index = 1; index <= AUTHOR_COUNT; index++) {
      yield createIfNotExists({
        _createdAt: createdAt(index),
        _id: authorId(index),
        _type: "author",
        bio: `${AUTHOR_NAMES[index - 1]} writes about structured content and data clients.`,
        name: AUTHOR_NAMES[index - 1],
      });
    }

    for (let index = 1; index <= POST_COUNT; index++) {
      const title = postTitle(index);
      yield createIfNotExists({
        _createdAt: createdAt(AUTHOR_COUNT + index),
        _id: postId(index),
        _type: "post",
        author: {
          _ref: authorId((index % AUTHOR_COUNT) + 1),
          _type: "reference",
        },
        body: `${title}.\n\nSeeded document ${pad(index, 3)} of ${POST_COUNT}, used to evaluate fate inside Sanity Studio: cursor pagination, live lists, and optimistic editing.`,
        publishedAt: createdAt(AUTHOR_COUNT + index),
        slug: { _type: "slug", current: `post-${pad(index, 3)}` },
        title,
      });
    }
  },
  title: `Seed ${AUTHOR_COUNT} authors and ${POST_COUNT} posts with deterministic ids`,
});
