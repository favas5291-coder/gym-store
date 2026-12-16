import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, webkit } from "playwright";
import { startStorefrontFixture, mockStorefront } from "./storefront-fixture.mjs";

// All traffic stays on loopback or the existing mocked API. Pagination is
// served in 12-item slices, including the 10,000-product test.
process.env.VITE_API_URL = "http://127.0.0.1:4598/api";
const store = await startStorefrontFixture(4598);
const proof = process.env.SCROLL_PROOF;
const cards = ".shop-results .gm-product-card[data-product-id]";
const brandPath = "/shop?brand=GymDrobe";
const id = i => String(i + 1).padStart(24, "0");
const ids = n => Array.from({length: n}, (_, i) => id(i));
function item(i) {
  const seed = store.products[i % 5];
  return { ...seed, id: id(i), _id: id(i), slug: seed.slug + "-" + i,
    name: seed.name + " " + String(i + 1).padStart(2, "0"),
    isFeatured: false, isActive: true };
}
const catalogue = Array.from({ length: 60 }, (_, i) => item(i));
const seen = page => page.locator(cards).evaluateAll(nodes => nodes.map(n => n.dataset.productId));
const waitForCount = (page, n) => page.waitForFunction(([selector, n]) =>
  document.querySelectorAll(selector).length === n, [cards, n]);
const end = page => page.getByText(/You.ve reached the end/i).first();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function session(browser, width, options, check) {
  const viewport = { width, height: width < 600 ? 844 : 900 };
  const record = Boolean(proof && options.record);
  const context = await browser.newContext({
    viewport, isMobile: width < 600, hasTouch: width < 600, reducedMotion: "reduce",
    ...(record ? { recordVideo: { dir: proof + "/raw", size: viewport } } : {}),
  });
  const label = browser.browserType().name() + "-" + width;
  const log = [], errors = [];
  await mockStorefront(context, catalogue);
  if (options.keyboard) await context.addInitScript(() => { delete window.IntersectionObserver; });
  await context.route(u => u.pathname === "/api/products", async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("placement")) return route.fallback();
    if (params.get("view") !== "cards") {
      if (!options.local) errors.push("Unexpected full catalogue request");
      return route.fallback();
    }
    const after = params.get("after");
    const start = after !== null ? Number(after.split(":").pop()) : (Number(params.get("page") || 1) - 1) * 12;
    const limit = Number(params.get("limit"));
    const brand = params.get("brand");
    const total = options.swap && !brand ? 1 : options.total ?? 60;
    log.push({ start, limit, after, brand });
    if (options.failure && start === 12 && log.length === 2)
      return route.fulfill({ status: 503, json: { success: false, message: "Try again" } });
    if (options.wait && start === 12 && brand) {
      await options.wait.promise;
    }
    const count = Math.max(0, Math.min(12, total - start));
    const products = Array.from({length: count}, (_, i) => item(start + i));
    if (options.swap && !brand) products[0] = { ...item(77), brand: "Other" };
    if (record) await delay(175);
    await route.fulfill({ json: {
      success: true, view: "cards", total, products,
      ...(options.legacy ? {} : { offset: start }),
      nextCursor: options.offsetOnly || start + count >= total ? null : "batch:" + (start + count),
    } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", e => errors.push(e.message));
  const capture = async name => {
    if (proof) await page.screenshot({ path: proof + "/scroll-" + label + "-" + name + ".png", animations: "disabled" });
  };
  try {
    await check(page, log, capture, label);
    assert.ok(log.every(r => r.limit === 12));
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(label, page.url(), log, errors, await seen(page));
    await capture("failure");
    throw e;
  } finally {
    await context.close();
    if (record) {
      await page.video().saveAs(proof + "/scroll-" + label + ".webm");
      await page.video().delete();
    }
  }
}

// Drive the viewport only. No continuation button, manual event dispatch or
// calls to application code. The observer must actually see each list end.
async function nearEnd(page, animate = false) {
  await page.locator(cards).last().evaluate((node, animate) => {
    const distance = node.getBoundingClientRect().bottom - innerHeight + 95;
    if (!animate) return window.scrollBy({ top: distance, behavior: "instant" });
    const start = performance.now(), y = scrollY;
    return new Promise(resolve => {
      function step(t) {
        const progress = Math.min(1, Math.max(0, (t - start) / 2000));
        window.scrollTo({top: y + distance * progress, behavior: "instant"});
        if (progress < 1) requestAnimationFrame(step);
        else resolve();
      }
      requestAnimationFrame(step);
    });
  }, animate);
}

async function fivePages(browser, width) {
  await session(browser, width, { record: true }, async (page, log, capture, label) => {
    await page.goto(store.url + brandPath);
    await waitForCount(page, 12);
    await page.evaluate(async () => {
      await document.fonts.ready;
      window.batchSamples = [];
      window.addEventListener("gymdrobe-cards-ready", event => {
        requestAnimationFrame(() => window.batchSamples.push(Math.round(performance.now() - event.detail)));
      });
    });
    const historyLength = await page.evaluate(() => history.length);
    assert.equal(await page.locator(".shop-results .pagination:visible").count(), 0);
    await capture("start");
    for (let n = 12; n <= 60; n += 12) {
      if (n !== 12) await nearEnd(page, Boolean(proof));
      await waitForCount(page, n);
      assert.deepEqual(await seen(page), ids(n));
      assert.deepEqual(log.map(r => r.start), Array.from({length: n / 12}, (_, i) => i * 12));
      assert.equal(page.url(), store.url + brandPath);
      assert.equal(await page.evaluate(() => history.length), historyLength);
      if (n === 36) await capture("middle");
    }
    await end(page).evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForFunction(() => window.batchSamples.length === 4);
    const batchMs = await page.evaluate(() => window.batchSamples);
    await capture("end");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForFunction(() => document.querySelector("footer")?.getBoundingClientRect().top < innerHeight);
    assert.deepEqual(log.map(r => r.after), [null, "batch:12", "batch:24", "batch:36", "batch:48"]);
    const card = page.locator(cards).nth(44).locator("a.gm-product-info-link");
    const before = await card.evaluate(el => {
      el.scrollIntoView({ block: "center", behavior: "instant" });
      return scrollY;
    });
    await card.click();
    await page.waitForURL(u => u.pathname === "/product/" + id(44));
    await page.locator(".product-detail-layout").waitFor();
    await page.goBack();
    await page.waitForURL(store.url + brandPath);
    await waitForCount(page, 60);
    await page.waitForFunction(y => Math.abs(scrollY - y) <= 4, before);
    assert.ok(await card.evaluate(el => el.getBoundingClientRect().top > 0 && el.getBoundingClientRect().bottom < innerHeight));
    assert.deepEqual(await seen(page), ids(60));
    assert.equal(log.length, 5, "Back should reuse the loaded results");
    await capture("back");
    if (proof) await writeFile(proof + "/scroll-" + label + ".json",
      JSON.stringify({ fixture: "60 demo products, 175ms simulated response delay", browser: browser.version(), width, requests: log, batchMs,
        restoredProduct: id(44), before, after: await page.evaluate(() => scrollY) }, null, 2));
    console.log("PASS", label, "five exact requests, 60 unique cards, footer, product Back with brand and position", before);
  });
}

async function recovery(browser) {
  for (const reconnect of [false, true]) {
    await session(browser, 390, { failure: true, offsetOnly: true }, async (page, log, capture, label) => {
      await page.goto(store.url + brandPath);
      await waitForCount(page, 12);
      await nearEnd(page);
      const retry = page.getByRole("button", {name: "Retry", exact: true});
      await retry.waitFor();
      assert.deepEqual(await seen(page), ids(12));
      if (reconnect) {
        await page.context().setOffline(true);
        await page.waitForFunction(() => !navigator.onLine);
        await page.context().setOffline(false);
      } else {
        await retry.scrollIntoViewIfNeeded();
        await capture("retry");
        await retry.click();
      }
      await waitForCount(page, 24);
      assert.deepEqual(await seen(page), ids(24));
      assert.deepEqual(log.map(r => r.start), [0,12,12]);
      console.log("PASS", label, "retained cards after HTTP 503 and retried the same offset on", reconnect ? "reconnect" : "Retry");
    });
  }
}

async function changeFilters(browser) {
  const wait = Promise.withResolvers();
  await session(browser, 1440, { wait, swap: true }, async (page, log, capture, label) => {
    try {
      await page.goto(store.url + brandPath);
      await waitForCount(page, 12);
      await Promise.all([
        page.waitForRequest(req => req.url().includes("after=")),
        nearEnd(page),
      ]);
      for (let i = 0; i < 4; i++) {
        await page.mouse.wheel(0, -340);
        await page.mouse.wheel(0, 340);
      }
      assert.equal(log.length, 2);
      await page.getByRole("button", {name: /Remove brand filter/}).click();
      await page.waitForURL(store.url + "/shop");
      await waitForCount(page, 1);
      wait.resolve();
      await delay(180);
      assert.deepEqual(await seen(page), [id(77)]);
      assert.deepEqual(log.map(r => r.start), [0,12,0]);
      await page.goBack();
      await page.waitForURL(store.url + brandPath);
      await page.locator(cards).first().waitFor();
      assert.ok(!(await seen(page)).includes(id(77)));
      await capture("filter-restored");
      console.log("PASS", label, "rapid scrolling, changed filters while loading, ignored late rows and restored filter");
    } finally {
      wait.resolve();
    }
  });
}

async function edgeCases(browser) {
  await session(browser, 1440, { total: 0 }, async (page, log) => {
    await page.goto(store.url + "/shop");
    await page.locator(".shop-results .empty-state h2").filter({hasText:/no products/i}).waitFor();
    assert.equal(await page.locator(cards).count(), 0);
    assert.equal(log.length, 1);
  });
  await session(browser, 390, { keyboard: true, legacy: true }, async (page, log) => {
    await page.goto(store.url + brandPath);
    await waitForCount(page, 12);
    const load = page.getByRole("button", {name: "Load more products", exact: true});
    await load.focus();
    await page.keyboard.press("Enter");
    await waitForCount(page, 24);
    assert.deepEqual(await seen(page), ids(24));
    assert.deepEqual(log.map(r => r.after), [null, "batch:12"]);
  });
  await session(browser, 390, { local: true }, async page => {
    await page.goto(store.url + brandPath + "&sort=price-high");
    await waitForCount(page, 12);
    await nearEnd(page);
    await waitForCount(page, 24);
    assert.equal(new Set(await seen(page)).size, 24);
    assert.equal(await page.locator(".sort-label select").inputValue(), "price-high");
  });
  await session(browser, 1440, { total: 10000, legacy: true }, async (page, log) => {
    await page.goto(store.url + brandPath);
    await waitForCount(page, 12);
    for (let n = 24; n <= 120; n += 12) {
      await nearEnd(page);
      await page.locator(cards + '[data-product-id="' + id(n - 1) + '"]').waitFor();
      assert.equal(log.length, n / 12);
    }
    const retained = await seen(page);
    assert.ok(retained.length <= 60 && retained.length >= 12, "the entire session cannot grow indefinitely");
    assert.equal(new Set(retained).size, retained.length);
    await page.evaluate(() => window.scrollTo({top: 0, behavior: "instant"}));
    await page.locator(cards + '[data-product-id="' + id(0) + '"]').waitFor();
    assert.equal(log.length, 10);
    console.log("PASS", browser.browserType().name(), "empty, keyboard, local sort and 10,000 products, fetched", log.length * 12, "mounted", retained.length);
  });
  await session(browser, 390, { total: 10000 }, async (page, log) => {
    await page.goto(store.url + brandPath + "&page=834");
    await waitForCount(page, 4);
    assert.deepEqual(await seen(page), [9996, 9997, 9998, 9999].map(id));
    assert.deepEqual(log.map(r => r.start), [9996]);
    await end(page).waitFor();
  });
}

try {
  if (proof) await mkdir(proof, { recursive: true });
  for (const [engine, executablePath] of [
    [chromium, process.env.GYMDROBE_CHROMIUM_PATH],
    [webkit, process.env.GYMDROBE_WEBKIT_PATH],
  ]) {
    if (process.env.GYMDROBE_PARTNER_BROWSER && process.env.GYMDROBE_PARTNER_BROWSER !== engine.name()) continue;
    const browser = await engine.launch({ executablePath });
    try {
      for (const width of [390,1440]) await fivePages(browser, width);
      await recovery(browser);
      await changeFilters(browser);
      await edgeCases(browser);
    } finally {
      await browser.close();
    }
  }
} finally {
  await store.server.close();
}
