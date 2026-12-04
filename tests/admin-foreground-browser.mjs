import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { startStorefrontFixture, mockStorefront } from "./storefront-fixture.mjs";

const port = Number(process.env.GYMDROBE_FIXTURE_PORT || 4631);
process.env.VITE_API_URL = "http://127.0.0.1:" + port + "/api";
const fixture = await startStorefrontFixture(port);
const admin = { id: "000000000000000000000121", name: "Test administrator", role: "admin" };
try {
  for (const engine of [chromium, webkit]) {
    const executablePath = engine === chromium ? process.env.GYMDROBE_CHROMIUM_PATH : process.env.GYMDROBE_WEBKIT_PATH;
    const browser = await engine.launch({ executablePath });
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await mockStorefront(context, fixture.products);
      await context.addInitScript(() => localStorage.setItem("gymdrobe-auth-token", "example-admin"));
      await context.route("**/api/products/admin**", route => route.fulfill({ json: {
        success: true, products: [], total: 0, pages: 1, categories: ["Clothing"], brands: [], suppliers: [],
      } }));
      let mode = "initial";
      let reportPending;
      const waitingForCheck = new Promise(resolve => { reportPending = resolve; });
      let sessionReads = 0;
      await context.route("**/api/auth/me", async route => {
        sessionReads++;
        if (mode === "hold") { reportPending(route); return; }
        if (mode === "expired") { await route.fulfill({ status: 401, json: { message: "Expired" } }); return; }
        await route.fulfill({ json: { success: true, user: admin } });
      });
      const page = await context.newPage();
      await page.goto(fixture.url + "/admin/products");
      await page.getByRole("button", { name: "+ Add product" }).click();
      const name = page.getByLabel("Product name").first();
      await name.fill("Unsaved foreground product");
      const field = await name.elementHandle();
      mode = "hold";
      const started = page.waitForRequest(request => request.url().endsWith("/api/auth/me"));
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await started;
      const pending = await waitingForCheck;
      assert.equal(await field.evaluate(el => el.isConnected && el.value), "Unsaved foreground product",
        "pending foreground authentication unmounted the unsaved product editor");
      const offline = page.waitForResponse(response => response.url().endsWith("/api/auth/me") && response.status() === 503);
      await pending.fulfill({ status: 503, json: { message: "Temporarily disconnected" } });
      await offline;
      assert.equal(await name.inputValue(), "Unsaved foreground product");
      mode = "ok";
      const rechecked = page.waitForResponse(response => response.url().endsWith("/api/auth/me") && response.status() === 200);
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await rechecked;
      assert.equal(await field.evaluate(el => el.isConnected && el.value), "Unsaved foreground product");
      mode = "expired";
      const rejected = page.waitForResponse(response => response.url().endsWith("/api/auth/me") && response.status() === 401);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await rejected;
      await name.waitFor({ state: "hidden" });
      await page.waitForFunction(() => !localStorage.getItem("gymdrobe-auth-token"));
      assert.ok(sessionReads >= 4);
      console.log("PASS", engine.name(), "kept unsaved admin product through pending/offline foreground verification and cleared it after session expiry");
    } finally { await browser.close(); }
  }
} finally { await fixture.server.close(); }
