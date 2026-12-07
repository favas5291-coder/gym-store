// Update the backend's copy of the same pure search engine used in the browser.
import { resolve } from "node:path";
import { rolldown } from "rolldown";

const destination = process.argv[2];
if (!destination) throw new Error("Provide the backend utils/storefrontSearchEngine.cjs output path.");
const bundle = await rolldown({ input: "src/utils/smartSearch.js" });
try {
  await bundle.write({ format: "cjs", file: resolve(destination),
    banner: "// Generated from gym-store/src/utils/smartSearch.js by scripts/build-search-engine.mjs." });
} finally {
  await bundle.close();
}
