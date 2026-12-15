// Synthetic customers only. Block all external traffic, native providers, payments and messages.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { mockStorefront, startStorefrontFixture, fixtureOrderId } from "./storefront-fixture.mjs";
const port = 4499;
process.env.VITE_API_URL = "http://127.0.0.1:" + port + "/api";
const folder = "test-results/customer-inbox";
await mkdir(folder, { recursive: true });
const fixture = await startStorefrontFixture(port);
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.GYMDROBE_CHROMIUM_PATH });
  for (const width of [390, 1400]) {
    const signedIn = width === 390;
    const context = await browser.newContext({ viewport: { width, height: 844 }, locale: "en-IN", reducedMotion: "reduce" });
    await mockStorefront(context, fixture.products, { signedIn });
    const preferences = { decided: false, language: "en", quietStart: 22, quietEnd: 8, orders: false,
      payments: false, delivery: false, returns: false, stock: false, offers: false, cart: false, push: false };
    const actions = [], errors = [];
    let items = [{ id: "a".repeat(24), title: "Packed for dispatch", body: "Open your order for details.",
      url: "/orders/" + fixtureOrderId, read: false, createdAt: "2026-01-01T02:15:00Z" }];
    await context.route("**/api/messages**", route => {
      const req = route.request();
      const resource = new URL(req.url()).pathname;
      const payload = req.postDataJSON();
      if (req.method() !== "GET") actions.push({ resource, payload });
      if (resource.endsWith("/preferences")) Object.assign(preferences, payload, { decided: true });
      if (resource.endsWith("/read")) items.forEach(item => { if (payload.all || item.id === payload.id) item.read = true; });
      if (req.method() === "DELETE") items = items.filter(item => !resource.endsWith("/" + item.id));
      return route.fulfill({ json: { success: true, preferences, channels: { push: false },
        items, watches: [], unread: items.filter(item => !item.read).length } });
    });
    const p = await context.newPage();
    p.setDefaultTimeout(15000);
    p.on("pageerror", e => errors.push(e.message));
    const button = name => p.getByRole("button", { name, exact: true });
    await p.goto(fixture.url + (signedIn ? "/account" : "/install"));
    await button("Allow inbox updates").waitFor();
    assert.equal(actions.length, 0);
    if (!signedIn) {
      await button("No thanks").click();
      await p.reload();
      await p.waitForLoadState("networkidle");
      assert.equal(await button("Allow inbox updates").count(), 0);
      assert.equal(actions.length, 0);
    } else {
      await button("Allow inbox updates").click();
      await p.getByRole("link", { name: "Manage notifications", exact: true }).waitFor();
      assert.equal(preferences.orders && preferences.payments && preferences.delivery && preferences.returns, true);
      assert.equal(preferences.cart || preferences.offers || preferences.stock || preferences.push, false);
      await p.reload();
      await p.waitForLoadState("networkidle");
      assert.equal(await button("Allow inbox updates").count(), 0);
    }
    await p.goto(fixture.url + "/notifications");
    if (!signedIn) await button("Set up a guest inbox").click();
    await p.getByText("Packed for dispatch", { exact: true }).waitFor();
    assert.equal(await p.locator(".inbox-message a").getAttribute("href"), "/orders/" + fixtureOrderId);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await p.screenshot({ path: folder + "/inbox-" + width + ".png", fullPage: true });
    await button(signedIn ? "Mark all as read" : "Mark as read").click();
    await p.getByText("Your inbox · 0 unread", { exact: true }).waitFor();
    await button("Delete").click();
    await p.getByText("No messages yet", { exact: true }).waitFor();
    if (signedIn) await p.getByRole("checkbox", { name: "Order updates", exact: true }).uncheck();
    await p.getByRole("checkbox", { name: "Back in stock", exact: true }).check();
    await p.locator(".inbox-language select").selectOption("ml");
    await p.locator(".inbox-primary").click();
    await p.waitForFunction(() => !document.querySelector(".inbox-panel[disabled]") && document.querySelector(".inbox-primary")?.disabled);
    assert.equal(preferences.language, "ml");
    assert.equal(preferences.orders, false);
    assert.equal(preferences.stock, true);
    assert.equal(preferences.push, false);
    assert.equal(actions.some(a => a.resource.endsWith("/devices")), false);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log("Passed customer inbox invitation, guest decline, opt-in, topic changes, Malayalam, deep link, read and delete.");
} finally {
  await browser?.close();
  await fixture.server.close();
}
