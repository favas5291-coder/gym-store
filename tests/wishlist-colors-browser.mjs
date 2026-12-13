// Local fixture only. The wishlist sync contract remains product IDs.
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { mockStorefront, startStorefrontFixture } from "./storefront-fixture.mjs";

process.env.VITE_API_URL = "http://127.0.0.1:4459/api";
const fixture = await startStorefrontFixture(4459);
const item = fixture.products[0];
try {
  for (const [engine, executablePath, width] of [
    [chromium, process.env.GYMDROBE_CHROMIUM_PATH, 1440],
    [webkit, process.env.GYMDROBE_WEBKIT_PATH, 390],
  ]) {
    const browser = await engine.launch({ executablePath });
    try {
      const context = await browser.newContext({ viewport: { width, height: 900 }, isMobile: width < 700 });
      await mockStorefront(context, [item]);
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      const button = name => page.getByRole("button", { name, exact: true }).first();
      const card = page.locator(".wishlist-grid .gm-product-info-link");
      await page.goto(fixture.url + "/product/" + item.id);
      await button("Colour White").click();
      await button("Save to wishlist").click();
      await button("Wishlisted").waitFor();
      await page.goto(fixture.url + "/wishlist");
      assert.match(await card.getAttribute("href"), /colour=White/);
      await page.reload();
      assert.match(await card.getAttribute("href"), /colour=White/);
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("gymdrobe-wishlist"))), [item.id]);
      await button("Remove " + item.name + " from wishlist").click();
      await page.waitForFunction(() => localStorage.getItem("gymdrobe-wishlist-colors") === "[]");
      await page.goto(fixture.url + "/shop");
      await button("Preview Blue " + item.name).click();
      await button("Save " + item.name + " to wishlist").click();
      await button("Remove " + item.name + " from wishlist").waitFor();
      await page.goto(fixture.url + "/wishlist");
      assert.match(await card.getAttribute("href"), /colour=Blue/);
      item.colors = item.colors.filter(color => color !== "Blue");
      await page.reload();
      assert.doesNotMatch(await card.getAttribute("href"), /colour=Blue/);
      item.colors.push("Blue");
      console.log("PASS", engine.name(), width, "wishlist colour, refresh, removal and retired variant");
    } finally {
      await browser.close();
    }
  }
} finally {
  await fixture.server.close();
}
