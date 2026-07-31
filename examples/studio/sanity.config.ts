import { defineConfig } from "sanity";
import { structureTool } from "sanity/structure";
import { schemaTypes } from "./src/schemaTypes/index.ts";
import { fateTool } from "./src/tool/index.ts";

const projectId = process.env["SANITY_STUDIO_PROJECT_ID"] || "ppsg7ml5";
const dataset = process.env["SANITY_STUDIO_DATASET"] || "fate";

export default defineConfig({
  dataset,
  name: "default",
  // The structure tool stays available so documents can be edited through the
  // regular studio pipeline in parallel with the fate tool — handy for
  // watching cross-tool liveness.
  plugins: [structureTool()],
  projectId,
  schema: { types: schemaTypes },
  title: "fate",
  tools: [fateTool()],
});
