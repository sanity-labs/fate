import { defineCliConfig } from "sanity/cli";

// Fallbacks let anyone spin up the example without a dotenv file.
const projectId = process.env["SANITY_STUDIO_PROJECT_ID"] || "ppsg7ml5";
const dataset = process.env["SANITY_STUDIO_DATASET"] || "fate";

export default defineCliConfig({
  api: { dataset, projectId },
  deployment: { autoUpdates: false },
  typegen: { formatGeneratedCode: false },
});
