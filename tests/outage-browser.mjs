import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { serve } from "./shoppable-server.mjs";

const { items, navigationOnly } = JSON.parse(await readFile("dist/browse-directory.json", "utf8"));
assert.equal(navigationOnly, true);
assert.ok(items.length);
const server = await serve(4298, "dist");
const origin = "http://127.0.0.1:4298";
const output = "test-results/storefront";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  // No Render, no React and no external scripts. The deployed HTML must
  // already contain a usable, branded opening, even on a slow first visit.
  const first = await browser.newPage({ viewport: {width: 390, height: 844}, javaScriptEnabled: false, serviceWorkers: "block" });
  await first.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await first.goto(origin + "/", { waitUntil: "domcontentloaded" });
  await first.locator("[data-saved-entrance] .gd-rail .berry").waitFor({ timeout: 8000 });
  assert.ok(await first.locator('[data-saved-entrance] a[href="/shop"]').count());
  assert.equal(await first.locator('a[href="/checkout"], a[href="/cart"]').count(), 0);
  await first.screenshot({path:output + "/saved-initial-html.png"});
  await first.close();
  for (const width of [375, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 880 }, serviceWorkers: "block" });
    page.setDefaultTimeout(6500);
    const errors = [], unexpected = [];
    let mode = "suspended";
    let completeProbe;
    const hold = new Promise(resolve => { completeProbe = resolve; });
    page.on("pageerror", error => {
      errors.push(error.message);
      console.error("Saved storefront crashed", error.message);
    });
    await page.route("**/*", async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin === origin) return route.continue();
      if (mode !== "healthy" && (req.method() !== "GET" ||
          (url.pathname.startsWith("/api/") && (url.pathname + url.search !== "/api/products?view=cards&limit=1" ||
          req.headers().authorization || req.headers().cookie)))) unexpected.push(req.method() + " " + url.pathname);
      if (url.pathname === "/api/products") {
        if (mode === "offline") return route.abort();
        if (mode === "checking") await hold;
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
    mode = "checking";
    await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
    await page.locator("[data-outage-directory] .od-banner button:disabled").waitFor();
    assert.match(await page.locator(".od-banner").innerText(), /Ordering is temporarily paused/i);
    await page.locator(".gd-rail .berry").waitFor();
    mode = "suspended";
    completeProbe();
    await page.locator(".od-banner button:enabled").waitFor();
    await visit("/");
    await page.locator(".gd-rail").waitFor();
    assert.equal(await page.locator(".od-intro h1").count(), 0);
    const hero = page.locator(".gd-story").first();
    await hero.locator("img").evaluate(image => image.decode());
    if (width === 375) {
      await page.evaluate(() => document.fonts.ready);
      const extra = page.locator(".gd-rail > .copper img");
      const peek = page.locator(".gd-rail > .pine img");
      assert.match(await peek.getAttribute("sizes"), /700px\) 9vw/);
      assert.equal(await extra.getAttribute("src"), null);
      await hero.focus();
      await hero.press("ArrowRight");
      await page.locator(".gd-rail > .copper img[src]").waitFor({state:"attached"});
      await page.waitForFunction(() => document.querySelector(".gd-rail > .pine img").sizes.includes("91vw"));
      await page.locator(".gd-rail > a").nth(1).press("Home");
      await page.waitForFunction(() => document.querySelector(".gd-rail").scrollLeft < 2);
    }
    for (const viewport of width === 375 ? [320,375,390,430,768] : [1024,1366,1440,1920]) {
      await page.setViewportSize({width:viewport, height: viewport < 1024 ? 844 : 1024});
      const box = await hero.boundingBox();
      assert.ok(Math.abs(box.height - box.width) < 2, JSON.stringify(box));
      const ratio = viewport < 701 ? .91 : viewport < 1024 ? .468 : .3276;
      assert.ok(Math.abs(box.width - viewport * ratio) < 7, JSON.stringify({viewport, box}));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({path:output + "/saved-home-" + viewport + ".png"});
    }
    await page.setViewportSize({width,height:880});
    if (width === 1440) {
      await page.emulateMedia({reducedMotion: "reduce"});
      const rail = page.locator(".gd-rail");
      const next = page.getByRole("button", {name: "Next campaign"});
      await next.click();
      await page.waitForFunction(() => document.querySelector(".gd-rail").scrollLeft > 10);
      const middle = await rail.evaluate(node => node.scrollLeft);
      await next.click();
      await page.waitForFunction(() => document.querySelector(".gd-next").disabled);
      await page.getByRole("button", {name: "Previous campaign"}).click();
      await page.waitForFunction(x => Math.abs(document.querySelector(".gd-rail").scrollLeft - x) < 2, middle);
    }
    await hero.focus();
    await hero.press("ArrowRight");
    assert.equal(await page.locator(".gd-rail > a").nth(1).evaluate(el => el === document.activeElement),true);
    await visit("/categories");
    await page.locator(".market-switch button").last().click();
    assert.equal(new URL(page.url()).searchParams.get("view"),"brands");
    await visit("/shop");
    const cards = page.locator(".od-grid a");
    assert.equal(await cards.count(), Math.min(items.length, 24));
    if (items.length > 24) {
      await cards.last().scrollIntoViewIfNeeded();
      await cards.nth(Math.min(items.length,48) - 1).waitFor();
    }
    if (items.length > 24) {
      await cards.nth(24).evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
      const y = await page.evaluate(() => scrollY);
      await cards.nth(24).click();
      await page.locator(".od-detail").waitFor();
      await page.locator(".od-back").click();
      await cards.nth(24).waitFor();
      assert.ok(await page.evaluate(old => old > 0 && Math.abs(old - scrollY) <= 4, y), "restore catalogue position");
    }
    const chosen = await cards.first().locator("strong").innerText();
    await page.locator(".od-search input").fill(chosen);
    await page.waitForURL(url => url.searchParams.get("search") === chosen);
    await page.locator(".od-grid strong").first().waitFor();
    await cards.first().click();
    assert.equal(await page.locator(".od-detail h1").innerText(), chosen);
    await page.locator(".od-back").click();
    await page.waitForURL(url => url.pathname === "/shop" && url.searchParams.get("search") === chosen);
    await cards.first().waitFor();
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
    await visit("/play");
    const film = page.locator(".gd-film video");
    await film.waitFor();
    assert.ok(await film.evaluate(node => node.paused && !node.autoplay));
    await visit("/find-gear");
    await page.locator(".od-help h1").waitFor();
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
    await page.locator(".od-search input").fill("yoga");
    await page.waitForURL(url => url.searchParams.get("search") === "yoga");
    const expectedUrl = page.url();
    mode = "healthy";
    await page.locator(".od-banner button").click();
    await page.locator("[data-outage-directory]").waitFor({ state: "detached" });
    await page.locator(".premium-storefront").waitFor();
    assert.equal(page.url(), expectedUrl);
    await page.close();
    console.log("Verified browse-only routes, order blocking and recovery at width", width);
  }
} finally {
  await browser.close();
  server.close();
}
