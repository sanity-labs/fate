import { defineMigration, del } from "sanity/migrate";

/**
 * Resets the dataset by deleting every `post` and `author` document.
 */
export default defineMigration({
  documentTypes: ["post", "author"],
  async *migrate(documents) {
    for await (const document of documents()) {
      yield del(document._id);
    }
  },
  title: "Delete all post and author documents",
});
