import { at, defineMigration, patch, set } from "sanity/migrate";

/**
 * Simulates multiplayer editing activity: small randomized patches against a
 * target set of posts. Run several instances of
 * `pnpm --filter fate-example-studio multiplayer` in parallel to produce a
 * concurrent edit storm that the live fate tool has to reconcile through
 * `client.listen`.
 *
 * Tunables (env vars):
 * - `MULTIPLAYER_TARGETS` — number of documents to touch (default 10).
 * - `MULTIPLAYER_ROUNDS` — patch rounds per document (default 3).
 * - `MULTIPLAYER_SESSION` — label stamped into the title suffix.
 */
export default defineMigration({
  documentTypes: ["post"],
  async *migrate(documents) {
    const targetCount = Number(process.env["MULTIPLAYER_TARGETS"]) || 10;
    const rounds = Number(process.env["MULTIPLAYER_ROUNDS"]) || 3;
    const session = process.env["MULTIPLAYER_SESSION"] || Math.random().toString(36).slice(2, 6);

    const targets: Array<{ id: string; title: string }> = [];
    for await (const document of documents()) {
      if (document._type !== "post" || targets.length >= targetCount) {
        continue;
      }
      const title = typeof document["title"] === "string" ? document["title"] : "Untitled";
      targets.push({ id: document._id, title });
    }

    for (let round = 1; round <= rounds; round++) {
      for (const target of targets) {
        const baseTitle = target.title.replace(/ \(edit [^)]*\)$/, "");
        const counter = Math.floor(Math.random() * 1000);
        yield patch(target.id, [
          at("title", set(`${baseTitle} (edit ${session}#${round}.${counter})`)),
          at("publishedAt", set(new Date().toISOString())),
        ]);
      }
    }
  },
  title: "Simulate concurrent multiplayer edits against a set of posts",
});
