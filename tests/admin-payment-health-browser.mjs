import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { mockStorefront, startStorefrontFixture } from "./storefront-fixture.mjs";

const port = Number(process.env.GYMDROBE_FIXTURE_PORT || 4719);
process.env.VITE_API_URL = `http://127.0.0.1:${port}/api`;
const fixture = await startStorefrontFixture(port);

try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({
      executablePath: engine === chromium
        ? process.env.GYMDROBE_CHROMIUM_PATH : process.env.GYMDROBE_WEBKIT_PATH,
    });
    try {
      const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
      const { user } = await mockStorefront(context, fixture.products, { signedIn: true });
      let health = {
        checkedAt: "2026-01-01T00:00:00.000Z",
        authentication: "verified", mode: "TEST", alerts: ["Live orders blocked."],
        checkoutEnabled: false, webhookConfigured: true,
        lastWebhookAt: null, lastCaptureAt: null, lastSettlementAt: null,
        merchantActivation: "unverified", bankVerification: "unverified",
        settlementEligibility: "unverified",
      };
      let requests = 0;
      await context.route("**/api/payments/admin/health", route => {
        requests++;
        assert.equal(route.request().method(), "GET");
        assert.match(route.request().headers().authorization, /^Bearer fixture-token/);
        return route.fulfill({ json: { success: true, health } });
      });
      await context.route("**/api/admin/dashboard?**", route => route.fulfill({
        json: { success: true, stats: {}, sales: { summary: {}, points: [] }, recentOrders: [] },
      }));
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      await page.goto(fixture.url + "/admin");
      await page.waitForURL(fixture.url + "/");
      assert.equal(requests, 0);
      await context.route("**/api/auth/me", route => route.fulfill({
        json: { success: true, user: { ...user, role: "admin" } },
      }));
      await page.goto(fixture.url + "/admin");
      const panel = page.getByRole("region", { name: "Razorpay" });
      await panel.getByText("Test mode", { exact: true }).waitFor();
      await panel.getByText("Live orders blocked.").waitFor();
      await panel.getByText("View payment details").click();
      await panel.getByText("Blocked", { exact: true }).waitFor();
      assert.equal(await panel.locator("dd").filter({ hasText: "Unverified" }).count(), 3);
      assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
      health = { ...health, mode: "LIVE", alerts: [], checkoutEnabled: true, lastCaptureAt: health.checkedAt };
      await panel.getByRole("button").click();
      await panel.getByText("Live mode", { exact: true }).waitFor();
      await page.setViewportSize({ width: 1366, height: 900 });
      await panel.getByText("Enabled", { exact: true }).waitFor();
      assert.equal(await panel.locator("dd").filter({ hasText: "Unverified" }).count(), 3);
      assert.equal(await panel.getByRole("alert").count(), 0);
      health = { mode: "LIVE" };
      await panel.getByRole("button").click();
      await panel.getByText("Mode unverified").waitFor();
      await panel.getByRole("alert").waitFor();
      console.log("PASS", engine.name(), "admin-only payment status, TEST alerts, LIVE evidence and incomplete-response handling");
    } finally {
      await browser.close();
    }
  }
} finally {
  await fixture.server.close();
}
