const { chromium, webkit, devices } = require("playwright");
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const production = process.env.GITHUB_EVENT_NAME === "push" && process.env.GITHUB_REF === "refs/heads/main";
const marker = 'meta[name="gymdrobe-storefront"][content="campaigns-v2"]';
const home = "https://www.gymdrobe.com/";

async function checkRelease(request) {
  // The hosting build and main-branch checks run concurrently. Time the
  // actual navigation in a clean page only after both hostnames update.
  const deadline = Date.now() + 165000;
  do {
    let ready = true;
    for (const url of ["https://gymdrobe.com/", home]) {
      const reply = await request.get(url, { timeout: 9000, headers: { "Cache-Control": "no-cache" } }).catch(() => null);
      ready = Boolean(reply?.ok() && new URL(reply.url()).protocol === "https:" &&
        (await reply.text()).includes('name="gymdrobe-storefront" content="campaigns-v2"'));
      await reply?.dispose();
      if (!ready) break;
    }
    if (ready) {
      console.log("Campaign release reached gymdrobe.com and www.gymdrobe.com");
      return;
    }
    await delay(6000);
  } while (Date.now() < deadline);
  throw new Error("Campaign release not confirmed on both public domains within the deployment window");
}

async function checkShopping(page, name) {
  const story = page.locator(".gd-rail .gd-story[data-home-lead]").first();
  await story.waitFor({state:"visible", timeout:20000});
  await story.locator("img").evaluate(img => img.decode());
  const box = await story.boundingBox();
  const observed = await page.evaluate(() => ({
    saved: !!document.querySelector("[data-outage-directory]"),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    readyMs: Math.round(performance.now()),
    firstContentMs: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime || 0) || null,
    heroPaintMs: window.__observedPaint || null,
  }));
  console.log(name, "campaign", JSON.stringify({ ...observed, width:Math.round(box.width), height:Math.round(box.height) }));
  assert.ok(Math.abs(box.width-box.height)<3 && box.width>200 && observed.overflow<=1);
  if (!observed.saved) return;
  const guarded = async () => {
    assert.equal(await page.locator('a[href="/checkout"],a[href="/cart"],form').count(), 0);
    assert.doesNotMatch(await page.locator("body").innerText(), /add to (bag|cart)|buy now|₹/i);
  };
  await guarded();
  await page.locator('.market-main .market-open[href="/shop"]').click({timeout:10000});
  await page.locator('.od-grid a[href^="/product/"]').first().click({timeout:10000});
  await page.locator(".od-detail h1").waitFor({timeout:10000});
  await guarded();
  await page.locator(".od-back").click({timeout:10000});
  await page.locator(".od-grid a").first().waitFor({timeout:10000});
  console.log(name, "saved catalogue, product details, back navigation and order pause verified");
  // Exercise a real browser Back on a product below the initial page too.
  const cards = page.locator('.od-grid a[href^="/product/"]');
  const counts = [await cards.count()];
  for (let batch = 0; batch < 2 && await page.locator(".od-more").count(); batch++) {
    await cards.last().evaluate(el => el.scrollIntoView({block:"end", behavior:"instant"}));
    await page.waitForFunction(n => document.querySelectorAll(".od-grid a").length > n, counts.at(-1), {timeout:10000});
    const urls = await cards.evaluateAll(links => links.map(a => a.pathname));
    assert.equal(new Set(urls).size, urls.length);
    counts.push(urls.length);
  }
  if (counts.length > 1) {
    const link = cards.nth(counts[0]);
    const before = await link.evaluate(el => {
      el.scrollIntoView({block:"center", behavior:"instant"});
      return { path:el.pathname, y:scrollY };
    });
    assert.ok(before.y > 0);
    await link.click({timeout:10000});
    await page.locator(".od-detail h1").waitFor({timeout:10000});
    assert.equal(new URL(page.url()).pathname, before.path);
    await page.goBack({waitUntil:"commit", timeout:10000});
    await page.waitForFunction(y => location.pathname === "/shop" && Math.abs(scrollY - y) <= 8,
      before.y, {timeout:10000});
    assert.equal(await link.evaluate(el => el.pathname), before.path);
    await guarded();
    console.log(name, "saved catalogue, unique products and browser Back verified", JSON.stringify(counts));
  }
}

(async () => {
  for (const [name,engine] of [["Desktop Chrome",chromium],["Pixel 7",chromium],["iPhone 15",webkit]]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage(devices[name]);
      if (production && name === "Desktop Chrome") await checkRelease(page.request);
      await page.addInitScript(() => {
        if (window.PerformanceObserver?.supportedEntryTypes?.includes("largest-contentful-paint")) {
          new PerformanceObserver(list => {
            for (const e of list.getEntries()) window.__observedPaint = Math.round(e.startTime);
          }).observe({type:"largest-contentful-paint", buffered:true});
        }
      });
      const insecure = new Set();
      page.on("request", req => {
        if (/^(http|ws):/.test(req.url())) insecure.add(new URL(req.url()).origin);
      });
      page.on("console", message => {
        if (/mixed content/i.test(message.text())) insecure.add("mixed content warning");
      });
      const response = await page.goto("https://www.gymdrobe.com/", {waitUntil:"domcontentloaded"});
      assert.equal(response.status(),200);
      await page.waitForLoadState("load");
      const result = await page.evaluate(async () => {
        const img = new Image();
        img.src = document.querySelector('link[rel~="icon"][sizes="96x96"]').href;
        await img.decode();
        return {secure:isSecureContext, width:img.naturalWidth, height:img.naturalHeight,
          loadMs:Math.round(performance.getEntriesByType("navigation")[0].loadEventEnd),
          scripts:[...new Set(Array.from(document.scripts).filter(s=>s.src).map(s=>new URL(s.src).origin))]};
      });
      console.log(name, JSON.stringify(result));
      assert.ok(result.secure && result.width===96 && result.height===96);
      if (production || await page.locator(marker).count()) await checkShopping(page, name);
      assert.deepEqual([...insecure],[]);
    } finally { await browser.close(); }
  }
})().catch(error=>{console.error(error);process.exitCode=1});
