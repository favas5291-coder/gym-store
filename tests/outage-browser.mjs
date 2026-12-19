import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { serve } from "./shoppable-server.mjs";

const { items, navigationOnly } = JSON.parse(await readFile("dist/browse-directory.json", "utf8"));
assert.equal(navigationOnly, true);
assert.ok(items.length);
const server = await serve(4298, "dist");
const origin = "http://127.0.0.1:4298";
const browser = await chromium.launch({ headless: true });
try {
  for (const width of [375, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 880 }, serviceWorkers: "block" });
    page.setDefaultTimeout(6500);
    const errors = [], unexpected = [];
    let mode = "suspended";
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin === origin) return route.continue();
      if (mode !== "healthy" && (req.method() !== "GET" ||
          (url.pathname.startsWith("/api/") && (url.pathname + url.search !== "/api/products?view=cards&limit=1" ||
          req.headers().authorization || req.headers().cookie)))) unexpected.push(req.method() + " " + url.pathname);
      if (url.pathname === "/api/products") {
        if (mode === "offline") return route.abort();
        return route.fulfill({
          status: mode === "suspended" ? 503 : 200,
          headers: { "Access-Control-Allow-Origin": "*" },
          json: mode === "healthy"
            ? {success:true, view:"cards", products:[{id:items[0].id, name:items[0].name}]}
            : {success:true, products:[]},
        });
      }
      return route.abort();
    });

    async function visit(path) {
      await page.goto(origin + path, { waitUntil: "domcontentloaded" });
      await page.locator("[data-outage-directory] .od-banner button:enabled").waitFor();
      const body = await page.locator("body").innerText();
      assert.match(body, /Ordering is temporarily paused/i);
      assert.doesNotMatch(body, /₹|add to (bag|cart)|buy now|in stock|sold out|out of stock/i);
      assert.equal(await page.locator('form, a[href="/checkout"], a[href="/cart"]').count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, path);
    }
    await visit("/");
    const cards = page.locator(".od-grid a");
    assert.equal(await cards.count(), Math.min(items.length, 24));
    if (items.length > 24) {
      await page.locator(".od-more").click();
      assert.equal(await cards.count(), Math.min(items.length, 48));
    }
    const chosen = await cards.first().locator("strong").innerText();
    await page.locator(".od-search input").fill(chosen);
    await cards.first().click();
    assert.equal(await page.locator(".od-detail h1").innerText(), chosen);
    await page.locator(".od-back").click();
    assert.equal(await page.locator(".od-search input").inputValue(), chosen);
    mode = "offline";
    await visit("/brands");
    await page.locator(".od-brands a").first().click();
    await cards.first().waitFor();
    for (const [route, category] of [["compression-t-shirts","Compression T-shirt"], ["gym-joggers","Joggers"], ["gym-bags","BAG"]]) {
      await visit("/collections/" + route);
      assert.equal(await cards.count(), Math.min(24, items.filter(item=>item.category === category).length));
    }
    const alias = items.find(item => item.slug);
    if (alias) {
      await visit("/product/" + alias.slug);
      assert.equal(await page.locator(".od-detail h1").innerText(), alias.name);
    }
    await visit("/help");
    assert.ok(await page.locator(".od-help details").count());
    mode = "malformed";
    for (const path of ["/cart", "/checkout"]) {
      await visit(path);
      assert.equal(await page.locator(".od-empty h1").innerText(), "Ordering is paused");
    }
    await visit("/shop");
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    mode = "healthy";
    await page.locator(".od-banner button").click();
    await page.locator("[data-outage-directory]").waitFor({ state: "detached" });
    await page.locator(".premium-storefront").waitFor();
    await page.close();
    console.log("Verified browse-only routes, order blocking and recovery at width", width);
  }
} finally {
  await browser.close();
  server.close();
}
