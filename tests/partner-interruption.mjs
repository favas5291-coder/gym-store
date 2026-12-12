// Start a separate worker against the browser fixture's disposable database.
// Simulate loss of the page-two feed, then allow the parent to terminate us.
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(
  path.resolve(process.env.GYMDROBE_MARKETPLACE_BACKEND_DIR, "package.json"),
);
process.once("message", async ({ dbName }) => {
  if (!/^gymdrobe_fixture_browser_[0-9a-f]+$/.test(dbName))
    throw Error("Expected isolated catalogue database");
  const mongoose = require("mongoose");
  await mongoose.connect(process.env.GYMDROBE_TEST_MONGO_URI, { dbName });
  const { tick } = require("./utils/partner/worker");
  await tick(async () => {
    throw Error("Controlled page two outage");
  });
  process.send("checkpointed");
  // Keep the IPC channel open until the test terminates this process.
  process.on("message", () => {});
});
