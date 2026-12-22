// Public, read-only production smoke test. No signed-in session, forms or payment.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { mkdir, writeFile } = require("node:fs/promises");
const output = "test-results/performance";
const shop = "https://www.gymdrobe.com/shop";
const liveCards = ".shop-results .gm-product-card[data-product-id]";
const allowed = new Set(["www.gymdrobe.com","gymdrobe.com","gym-drobe-backend.onrender.com",
  "cdn.shopify.com","images.meesho.com","res.cloudinary.com","coitonic.com","www.coitonic.com"]);
async function review(browser, width) {
  const ctx = await browser.newContext({ viewport: {width, height: 920},
    hasTouch: width < 600, isMobile: width < 600, reducedMotion: "reduce", serviceWorkers: "block" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(22000);
  let cards = liveCards;
  const timings = [];
  const catalogue = [];
  page.on("response", response => {
    const url = new URL(response.url());
    if (url.pathname !== "/api/products") return;
    // No customer identifiers, URLs or arbitrary query strings in CI.
    const view = url.searchParams.get("view") === "cards" ? "cards" : "other";
    const timing = response.headers()["server-timing"] || "";
    catalogue.push({view, status:response.status(), serverTiming:timing});
  });
  await ctx.route("**/*", route => {
    const req = route.request();
    const {protocol, hostname} = new URL(req.url());
    return protocol === "https:" && allowed.has(hostname) && ["GET", "HEAD", "OPTIONS"].includes(req.method())
      ? route.continue() : route.abort();
  });
  try {
    await page.goto(shop, {waitUntil: "domcontentloaded"});
    // The emergency build declares its mode before any browser-side request.
    // A recovered API can switch the same document back to the live store.
    const savedCards = '[data-outage-directory] .od-grid a[href^="/product/"]';
    await page.locator(liveCards + ", " + savedCards).first().waitFor();
    const saved = await page.locator(savedCards).count() > 0;
    if (saved) {
      assert.equal(await page.evaluate(() => window.__GYMDROBE_NAVIGATION_ONLY__ === true), true);
      cards = savedCards;
      await page.locator(".od-more").waitFor({state:"attached"});
      assert.match(await page.locator(".od-banner").innerText(), /Ordering is temporarily paused/i);
      assert.equal(await page.locator('a[href="/checkout"], a[href="/cart"], form').count(), 0);
      assert.equal(await page.locator(".pagination:visible").count(), 0);
    } else {
      await page.locator(".shop-results [data-feed-end]").first().waitFor({state: "attached"});
      assert.equal(await page.locator(".shop-results .pagination:visible").count(), 0);
    }
    const list = page.locator(cards);
    const identities = () => list.evaluateAll(items => items.map(n => n.matches("a") ? n.href : n.querySelector("a.gm-product-info-link").href));
    const counts = [await list.count()];
    let seen = await identities();
    await page.screenshot({path: output + "/shop-" + width + "-start.png"});
    for (let batch = 0; batch < 2; batch++) {
      const count = seen.length;
      const start = Date.now();
      await list.last().evaluate(node => node.scrollIntoView({block:"end",behavior:"instant"}));
      await page.waitForFunction(([s,n]) => document.querySelectorAll(s).length > n, [cards,count]);
      timings.push(Date.now() - start);
      const next = await identities();
      assert.deepEqual(next.slice(0, count), seen);
      assert.equal(new Set(next).size, next.length, "Repeated product and colour");
      seen = next;
      counts.push(next.length);
    }
    const row = list.nth(counts[1]-3);
    const item = saved ? row : row.locator("a.gm-product-info-link");
    const anchor = await item.getAttribute("href");
    const before = await item.evaluate(el => {
      el.scrollIntoView({block:"center",behavior:"instant"});
      return window.scrollY;
    });
    await item.click();
    await page.waitForURL(url => url.pathname.startsWith("/product/"));
    await page.locator(saved ? ".od-detail h1" : ".product-detail-layout").waitFor();
    if (saved) {
      assert.equal(new URL(page.url()).pathname, new URL(anchor, shop).pathname);
      assert.doesNotMatch(await page.locator(".od-detail").innerText(), /add to (bag|cart)|buy now|₹/i);
    }
    await page.goBack();
    await page.waitForURL(shop);
    await page.waitForFunction(y => Math.abs(window.scrollY - y) <= 8, before);
    assert.equal(await item.getAttribute("href"), anchor);
    const after = await page.evaluate(() => window.scrollY);
    await page.screenshot({path: output + "/shop-" + width + "-back.png"});
    const result = {width, mode: saved ? "saved" : "live", counts, catalogue, anchor, before, after, elapsedUntilMoreCardsMs: timings};
    console.log("SHOP_SCROLL", JSON.stringify(result));
    await writeFile(output + "/scroll-" + width + ".json", JSON.stringify(result, null, 2));
  } catch (err) {
    console.error("SCROLL_CHECK", width, "cards", await page.locator(cards).count());
    await page.screenshot({path: output + "/shop-" + width + "-error.png"}).catch(() => {});
    throw err;
  } finally {
    await ctx.close();
  }
}
(async () => {
  await mkdir(output, {recursive: true});
  const browser = await chromium.launch({channel:"chrome"});
  try {
    for (const width of [390,1440]) await review(browser, width);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
