// Run the exact same driver, catalogue and browser settings against both immutable builds.
import assert from "node:assert/strict";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { chromium, webkit } from "playwright";
import { normalizeCartItem } from "../src/utils/cartUtils.js";
import { getDiscountedPrice } from "../src/utils/productPricing.js";
import { createWebKitLink } from "./shoppable-webkit-link.mjs";
import { observeStorefront } from "./shoppable-observer.mjs";

const products = JSON.parse(
  await readFile(
    new URL("./fixtures/shoppable/catalogue.json", import.meta.url),
  ),
).products;
const tee = products.find((p) => p.id === "6ad2351ed8f991271e3d1a8b");
const outside = products.find((p) => p.name === "Microfiber Sports Towels");
assert.ok(products.indexOf(outside) >= 8);
const paths = {
  home: "/",
  department: "/",
  shop: "/shop",
  filter: "/shop?gender=Men",
  search: "/shop?search=black+gym+tee",
  product: "/product/" + tee.id,
  cart: "/cart",
  checkout: "/checkout",
  typing: "/",
};
const listRoutes = new Set(["home", "department", "shop", "filter", "search"]);
// Identities of the photographs in the deployed home rail before responsive
// derivatives were introduced. The QA script also runs against that older build.
const legacyRailPhoto = {
  "6ad2351ed8f991271e3d1a8b": "black-compression",
  "6ad258d9d8f991271e3d1f11": "womens-compression",
  "6ad33a71c828933c08131938": "dropset-black",
};
const catalogue = {};
const previewsFile =
  process.env.SHOPPABLE_PREVIEWS ||
  new URL("../src/utils/cataloguePhotoPreviews.json", import.meta.url);
const previews = JSON.parse(
  await readFile(previewsFile, "utf8").catch((e) => {
    if (e.code !== "ENOENT") throw e;
    return "{}";
  }),
);
function photoUrls(value) {
  if (typeof value === "string") return /^https?:/.test(value) ? [value] : [];
  return value && typeof value === "object"
    ? Object.values(value).flatMap(photoUrls)
    : [];
}
for (const p of products) {
  const photos = [...new Set(photoUrls([p.image, p.images, p.colorImages]))];
  const portrait = legacyRailPhoto[p.id];
  const local = portrait
    ? [240, 480, 800].map(
        (width) => "/media/home-gear/" + portrait + "-" + width + ".webp",
      )
    : [];
  for (const photo of photos) {
    const preview = previews[photo];
    if (preview)
      for (const width of preview[3])
        local.push("/media/catalogue/" + preview[0] + "-" + width + "." + (preview[4] || "webp"));
  }
  catalogue[p.id] = {
    name: p.name,
    price: getDiscountedPrice(p),
    photos,
    local,
  };
}
const cartItem = normalizeCartItem(tee, 1, "S", "BLACK");
const origin = process.env.SHOPPABLE_ORIGIN || "http://127.0.0.1:4551";
const revision = process.env.SHOPPABLE_REVISION || "working-tree";
const profile = process.env.SHOPPABLE_PROFILE || "mobile390";
const out = path.resolve(
  process.env.SHOPPABLE_OUTPUT || "test-results/shoppable",
);
const routes = (
  process.env.SHOPPABLE_ROUTES || Object.keys(paths).join(",")
).split(",");
const trials = Number(process.env.SHOPPABLE_TRIALS || 3);
const firstTrial = Number(process.env.SHOPPABLE_FIRST_TRIAL || 1);
const timeout = Number(process.env.SHOPPABLE_TIMEOUT || 20000);
const isWebKit = profile.startsWith("webkit");
const engine = isWebKit ? webkit : chromium;
const width = profile.includes("360")
  ? 360
  : profile === "desktop"
    ? 1440
    : 390;
const height = profile.includes("360")
  ? 800
  : profile === "desktop"
    ? 960
    : 844;
const executablePath = isWebKit
  ? process.env.WEBKIT_EXECUTABLE_PATH
  : process.env.CHROME_PATH;
await mkdir(out, { recursive: true });
const shaped =
  isWebKit &&
  origin.startsWith("https:") &&
  process.env.SHOPPABLE_WEBKIT_SHAPE !== "0";
const hosts = new Set([
  "127.0.0.1",
  "localhost",
  new URL(origin).hostname,
  "fonts.gstatic.com",
  "fonts.googleapis.com",
]);
for (const item of Object.values(catalogue))
  for (const url of item.photos) hosts.add(new URL(url).hostname);
const webkitLink = shaped ? await createWebKitLink(hosts) : null;
const cdpEndpoint = process.env.SHOPPABLE_CDP;
const browser = cdpEndpoint
  ? await chromium.connectOverCDP(cdpEndpoint)
  : await engine.launch({
      executablePath,
      headless: true,
      ...(webkitLink && {
        proxy: { server: webkitLink.url },
        env: { ...process.env, NO_PROXY: "", no_proxy: "" },
      }),
      ...(isWebKit
        ? {}
        : { args: ["--no-sandbox", "--disable-dev-shm-usage"] }),
    });
const file = path.join(out, revision + "-" + profile + ".jsonl");
let failures = 0;

async function traceNetwork(context, page) {
  if (isWebKit) return { entries: [] };
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setBypassServiceWorker", { bypass: true });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: 200000,
    uploadThroughput: 93750,
  });
  const entries = [],
    active = new Map();
  cdp.on("Network.requestWillBeSent", (e) => {
    const item = {
      url: e.request.url,
      kind: e.type,
      start: e.timestamp,
      initiator: e.initiator?.type,
      priority: e.request.initialPriority,
    };
    entries.push(item);
    active.set(e.requestId, item);
  });
  cdp.on("Network.responseReceived", (e) =>
    Object.assign(active.get(e.requestId) || {}, {
      headers: e.timestamp,
      status: e.response.status,
      fromDiskCache: e.response.fromDiskCache,
    }),
  );
  cdp.on("Network.loadingFinished", (e) =>
    Object.assign(active.get(e.requestId) || {}, {
      end: e.timestamp,
      bytes: e.encodedDataLength,
    }),
  );
  cdp.on("Network.loadingFailed", (e) =>
    Object.assign(active.get(e.requestId) || {}, {
      end: e.timestamp,
      error: e.errorText,
    }),
  );
  return { entries, cdp };
}
async function finishTrace(cdp, file) {
  const done = new Promise((resolve) =>
    cdp.once("Tracing.tracingComplete", resolve),
  );
  await cdp.send("Tracing.end");
  const { stream } = await done,
    parts = [];
  while (true) {
    const part = await cdp.send("IO.read", { handle: stream });
    parts.push(Buffer.from(part.data, part.base64Encoded ? "base64" : "utf8"));
    if (part.eof) break;
  }
  await cdp.send("IO.close", { handle: stream });
  await writeFile(file, gzipSync(Buffer.concat(parts)));
}
async function collect(page) {
  return page.evaluate(() => {
    const audit = window.shoppingAudit,
      nav = performance.getEntriesByType("navigation")[0];
    audit.scanning = false;
    return {
      ...audit,
      viewport: [innerWidth, innerHeight],
      dpr: devicePixelRatio,
      userAgent: navigator.userAgent,
      endObservation: performance.now(),
      title: document.title,
      href: location.href,
      ttfb: nav.responseStart,
      htmlBytes: nav.transferSize,
      resources: performance.getEntriesByType("resource").map((r) => ({
        url: r.name,
        kind: r.initiatorType,
        start: r.startTime,
        headers: r.responseStart,
        end: r.responseEnd,
        transfer: r.transferSize,
        encoded: r.encodedBodySize,
      })),
    };
  });
}
async function visit(page, route, trial) {
  await page.goto(origin + paths[route], {
    waitUntil: "commit",
    timeout: 45000,
  });
  if (route === "department") {
    const link = page.locator('a.department-tile[href*="gender=Men"]').first();
    await link.click({ timeout });
  }
  if (route === "home") {
    // Begin the approach at the actual rail location even when it still
    // contains only loading UI. Waiting for populated #featured skews the base.
    const section = page
      .locator(".cinematic-home #featured, .cinematic-home .catalog-status")
      .first();
    await section.waitFor({ state: "attached", timeout });
    await page.waitForFunction(
      () => !document.documentElement.hasAttribute("data-opening-active"),
      null,
      { timeout },
    );
    await section.evaluate((node) => {
      window.shoppingAudit.approach = performance.now();
      window.shoppingAudit.start = window.shoppingAudit.approach;
      // The opening cover can disappear before WebKit has applied the page
      // styles. Keep timing the handoff, but never scroll an inert, hidden app.
      if (document.documentElement.hasAttribute("data-home-boot")) return;
      scrollTo({
        top: scrollY + node.getBoundingClientRect().top - innerHeight * 0.13,
        behavior: "instant",
      });
    });
    // Campaign layout can expand after the rail first approaches. Follow it
    // without resetting the shopper's clock or counting a hidden card.
    await page.locator("#featured .gm-product-card").first().waitFor({state:"attached", timeout});
    await page.waitForFunction(
      () => !document.documentElement.hasAttribute("data-home-boot"),
      null,
      { timeout },
    );
    await page.locator("#featured").evaluate(node => {
      const offset = node.getBoundingClientRect().top;
      if (offset < 0 || offset > innerHeight * 0.3) {
        window.shoppingAudit.railDisplacement = offset - innerHeight * 0.13;
        scrollTo({top: scrollY + offset - innerHeight * 0.13, behavior: "instant"});
      }
    });
  }
  if (listRoutes.has(route)) {
    const rowReady = () => shoppingAudit.cards[0] && shoppingAudit.cards[1];
    let belowFold = null;
    try {
      await page.waitForFunction(rowReady, null, { timeout });
    } catch (error) {
      // A price below the fold has no navigation-to-visible time. Record that
      // separately, then verify the real photos, prices and links after a scroll.
      if (route !== "search" || error.name !== "TimeoutError") throw error;
      belowFold = await page.evaluate(() => {
        const prices = [...document.querySelectorAll(".shop-results .gm-product-price strong")].slice(0, 2);
        const tops = prices.map(node => node.getBoundingClientRect().top);
        return tops.length === 2 && tops.some(y => y >= innerHeight)
          ? { priceTops: tops, viewportHeight: innerHeight, observedUntil: performance.now() } : null;
      });
      if (!belowFold) throw error;
      await page.locator(".shop-results .gm-product-card").first().evaluate(card => card.scrollIntoView({block:"center", behavior:"instant"}));
      await page.waitForFunction(rowReady, null, { timeout });
    }
    const before = await collect(page);
    if (belowFold) before.belowFold = belowFold;
    // Pin identity as well as price so a faster unrelated product cannot pass.
    const secondId =
      route === "home"
        ? "6ad33a71c828933c08131938"
        : route === "search"
          ? "6ad258d9d8f991271e3d1f11"
          : "6ad24b64d8f991271e3d1eee";
    assert.deepEqual(
      before.cards.map((slot) => slot.id),
      [tee.id, secondId],
      "Expected the actual first row of the frozen catalogue",
    );
    const selected = before.cards[(trial - 1) % 2];
    const selector =
      (route === "home" ? "#featured " : "") +
      'a.gm-product-image[href="' +
      selected.href +
      '"]';
    const clickAt = await page.evaluate(() => performance.now());
    await page.locator(selector).first().click({ timeout });
    await page.waitForURL(new URL(selected.href, origin).href, { timeout });
    await page
      .getByRole("heading", { level: 1, name: selected.name, exact: true })
      .waitFor({ timeout });
    before.linkConfirmed = {
      href: new URL(page.url()).pathname,
      latencyMs: await page.evaluate(
        (start) => performance.now() - start,
        clickAt,
      ),
    };
    return before;
  }
  if (route === "product") {
    await page.waitForFunction(() => shoppingAudit.ready, null, { timeout });
    await page.locator(".main-photo").click({ timeout });
    await page.waitForFunction(() => shoppingAudit.viewerPhoto, null, {
      timeout,
    });
  } else if (route === "typing") {
    const input = page.locator("input[data-storefront-search]");
    await page.waitForFunction(
      () => !document.documentElement.hasAttribute("data-opening-active"),
      null,
      { timeout },
    );
    await input.click({ timeout });
    await input.pressSequentially("microfiber", { delay: 65, timeout });
    await page.waitForFunction(
      () => shoppingAudit.suggestion && shoppingAudit.inputs.length === 10,
      null,
      { timeout },
    );
    await page.evaluate(
      ({ id, name, price }) => {
        shoppingAudit.outsideFirstEight = {
          inputs: shoppingAudit.inputs,
          submit: shoppingAudit.submit,
          suggestion: shoppingAudit.suggestion,
        };
        Object.assign(shoppingAudit, {
          inputs: [],
          submit: null,
          suggestion: null,
          target: { id, name, price, query: "black gym tee" },
        });
      },
      { id: tee.id, name: tee.name, price: catalogue[tee.id].price },
    );
    await input.fill("");
    await input.pressSequentially("black gym tee", { delay: 65, timeout });
    await page.waitForFunction(
      () => shoppingAudit.suggestion && shoppingAudit.inputs.length >= 13,
      null,
      { timeout },
    );
    await page.evaluate(() => {
      shoppingAudit.blackGymTee = {
        inputs: [...shoppingAudit.inputs],
        submit: shoppingAudit.submit,
        suggestion: shoppingAudit.suggestion,
      };
    });
    if (trial === 1) {
      for (const query of [
        "Microfiber Sports Towels",
        "microfibr towels",
        "t-shirt under 800",
      ]) {
        await input.fill(query);
        const expected = query.includes("800") ? tee.id : outside.id;
        await page
          .locator('.gs-product:is([href="/product/' + expected + '"],[href^="/product/' + expected + '?"])')
          .waitFor({ timeout });
      }
      await input.fill("creatine");
      await input.fill("microfiber");
      await page
        .locator('.gs-product:is([href="/product/' + outside.id + '"],[href^="/product/' + outside.id + '?"])')
        .waitFor({ timeout });
      await page.waitForTimeout(400);
      const suggestions = await page
        .locator(".gs-product")
        .evaluateAll((options) => options.map((a) => a.getAttribute("href")));
      assert.ok(
        suggestions.includes("/product/" + outside.id) &&
          suggestions.every((href) => href && new URL(href, origin).pathname === "/product/" + outside.id),
        "Stale result after rapid input",
      );
    }
  } else {
    const heading = route === "cart" ? "Shopping bag" : "Complete your order";
    await page
      .getByRole("heading", { name: heading, level: 1 })
      .waitFor({ timeout });
    await page
      .getByText(tee.name, { exact: true })
      .first()
      .waitFor({ timeout });
    await page.evaluate(() => {
      shoppingAudit.ready = { at: performance.now(), populated: true };
    });
  }
  return collect(page);
}
try {
  for (let run = firstTrial; run < firstTrial + trials; run++)
    for (const route of routes) {
      assert.ok(paths[route], "Unknown route " + route);
      const context = cdpEndpoint
        ? browser.contexts()[0]
        : await browser.newContext({
            viewport: { width, height },
            deviceScaleFactor: profile === "desktop" ? 1 : 2,
            isMobile: profile !== "desktop",
            hasTouch: profile !== "desktop",
            ignoreHTTPSErrors: true,
            serviceWorkers: "block",
          });
      const target =
        route === "typing"
          ? { ...catalogue[outside.id], id: outside.id, query: "microfiber" }
          : { ...catalogue[tee.id], id: tee.id };
      const page = await context.newPage();
      if (cdpEndpoint) {
        const session = await context.newCDPSession(page);
        await session.send("Network.clearBrowserCache");
        await session.send("Storage.clearDataForOrigin", {
          origin,
          storageTypes: "all",
        });
        await session.detach();
      }
      await page.addInitScript(observeStorefront, { catalogue, route, target });
      if (route === "cart" || route === "checkout")
        await page.addInitScript(
          (item) =>
            localStorage.setItem("gymdrobe-cart", JSON.stringify([item])),
          cartItem,
        );
      const { entries: network, cdp } = await traceNetwork(context, page);
      for (const cache of ["cold", "warm"]) {
        const begin = network.length;
        const record =
          process.env.SHOPPABLE_TRACE === "1" &&
          cdp &&
          run === 1 &&
          cache === "cold";
        if (record)
          await cdp.send("Tracing.start", {
            categories:
              "devtools.timeline,blink.user_timing,loading,disabled-by-default-devtools.timeline,disabled-by-default-devtools.screenshot",
            transferMode: "ReturnAsStream",
          });
        const row = {
          revision,
          profile,
          trial: run,
          cache,
          route,
          settings: {
            viewport: [width, height],
            dpr: profile === "desktop" ? 1 : 2,
            transport:
              !isWebKit || shaped
                ? "150ms, 1.6Mbps down, 750kbps up"
                : "unshaped WebKitGTK",
            cpu: isWebKit ? "native host" : "4x",
            serviceWorkers: "blocked",
          },
        };
        try {
          if (cache === "warm") await page.goto("about:blank");
          row.result = await visit(page, route, run);
          if (route === "home" && cache === "cold" && isWebKit) {
            // Diagnose the existing budget with timings from the controlled
            // fixture. Omit query strings, external URLs and shopper data.
            const timings = await page.evaluate(() => {
              const photos = new Set(Array.from(document.querySelectorAll("#featured .gm-product-image img")).slice(0, 2).map(img => img.currentSrc));
              const timing = performance.getEntriesByType("resource").filter(r =>
                photos.has(r.name) || r.name.startsWith(location.origin + "/media/campaign/") ||
                r.name.startsWith(location.origin + "/assets/HomeProductSections-")
              ).map(r => [photos.has(r.name) ? "first row" : new URL(r.name).pathname.split("/").pop(),
                          Math.round(r.startTime), Math.round(r.responseEnd)]);
              return { approach: Math.round(window.shoppingAudit.approach), timing };
            });
            console.log("Home image timings (ms)", JSON.stringify(timings));
            if (width <= 700 && await page.locator(".gd-rail .gd-story").count()) {
              const earlyBanners = timings.timing.filter(([name, start]) =>
                (name === "hero-mobile.webp" || name === "editorial.webp") && start <= timings.approach);
              assert.deepEqual(earlyBanners, [], "Later banners competed with the first mobile row");
            }
          }
        } catch (error) {
          failures++;
          row.error = error.message;
          row.diagnostic = await page
            .evaluate(() => ({
              audit: window.shoppingAudit,
              body: document.body.innerText.slice(0, 650),
              cards: [...document.querySelectorAll(".gm-product-card")]
                .slice(0, 2)
                .map((n) => ({
                  text: n.innerText,
                  src: n.querySelector("img")?.currentSrc,
                  box: n.getBoundingClientRect().toJSON(),
                })),
            }))
            .catch(() => null);
        }
        if (record) {
          row.trace = revision + "-" + profile + "-" + route + "-trace.json.gz";
          await finishTrace(cdp, path.join(out, row.trace));
        }
        row.network = network.slice(begin);
        if (webkitLink) {
          row.tunnelTotals = Object.fromEntries(webkitLink.totals);
          assert.ok(
            row.tunnelTotals[new URL(origin).host],
            "WebKit bypassed the shaping tunnel for the application",
          );
        }
        await appendFile(file, JSON.stringify(row) + "\n");
        console.log(
          run,
          profile,
          cache,
          route,
          row.error?.split("\n")[0] || (row.result.belowFold ? "price below fold; verified after scroll" :
            Math.round(
              (row.result.cards[0]?.at ??
                row.result.ready?.at ??
                row.result.suggestion?.at) - row.result.start,
            )),
        );
      }
      if (cdpEndpoint) await page.close();
      else await context.close();
    }
} finally {
  await browser.close();
  webkitLink?.close();
}
if (failures) process.exitCode = 1;
