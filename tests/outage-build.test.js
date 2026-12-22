import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { buildCatalogue, buildSitemap, buildSnapshot } from "../scripts/generate-sitemap.mjs";
import { writeStorefrontDocuments } from "../scripts/storefront-documents.mjs";

const origin = "https://www.gymdrobe.com";
const api = "https://gym-drobe-backend.onrender.com/api";
const saved = JSON.parse(await readFile(new URL("../scripts/public-directory.json", import.meta.url), "utf8"));
const noDelay = async () => {};
const suspended = (xml, status = 503) => async (url, options) => {
  assert.equal(options.redirect, "error");
  if (url === api + "/products") return new Response(null, { status });
  assert.equal(url, origin + "/sitemap.xml");
  return new Response(xml);
};

test("the saved directory contains only published IDs with public navigation fields", async () => {
  const xml = buildSitemap(origin, saved);
  const { data, directory } = await buildCatalogue(origin, api, suspended(xml), noDelay);
  assert.equal(directory.navigationOnly, true);
  assert.equal(directory.items.length, saved.length);
  assert.equal(new Set(directory.items.map(item => item.id)).size, saved.length);
  for (const item of directory.items) {
    assert.deepEqual(Object.keys(item).sort(), ["brand", "category", "id", "image", "name", ...(item.slug ? ["slug"] : [])]);
    if (item.slug) assert.match(item.slug, /^[A-Za-z0-9_-]{1,200}$/);
    assert.match(item.id, /^[a-f0-9]{24}$/);
    assert.match(item.image, /^https:\/\/(images\.meesho\.com|cdn\.shopify\.com)\//);
    assert.doesNotMatch(item.name + item.brand + item.category, /[<>₹]|\bin stock\b|\bsold out\b/i);
  }
  assert.equal(buildSitemap(origin, data.products), xml);
  const snapshot = buildSnapshot(origin, data.products, directory.navigationOnly);
  assert.equal(snapshot.observedAt, null);
  assert.deepEqual(snapshot.shopPreview, []);
  assert.deepEqual(snapshot.collections.map(c => c.route).sort(),
    ["/collections/compression-t-shirts", "/collections/gym-bags", "/collections/gym-joggers"]);
  assert.doesNotMatch(JSON.stringify(snapshot.entries), /"(price|offers|availability|stock|aggregateRating)":/);
});

test("provider billing and repeated transport timeouts still require current published links", async () => {
  const xml = buildSitemap(origin, saved);
  for (const failure of [402, "TimeoutError", "ETIMEDOUT"]) {
    const request = async (url, options) => {
      if (url === api + "/products" && failure !== 402) {
        if (failure === "TimeoutError") throw new DOMException("deadline", failure);
        throw new TypeError("failed", { cause: { code: failure } });
      }
      return suspended(xml, 402)(url, options);
    };
    const { directory } = await buildCatalogue(origin, api, request, noDelay);
    assert.equal(directory.navigationOnly, true);
    assert.equal(directory.items.length, saved.length);
    assert.ok(directory.items.every(item => !("stock" in item) && !("price" in item)));
  }
  await assert.rejects(buildCatalogue(origin, api, suspended(xml, 401), noDelay), /HTTP 401/);
  await assert.rejects(buildCatalogue(origin, api, async () => new Response("<html>"), noDelay), SyntaxError);
});

test("a healthy API clears emergency data, errors outside the outage policy fail closed", async () => {
  const live = { products: [{ id: "test", name: "Live tee", price: 350, stock: 3 }] };
  const { data, directory } = await buildCatalogue(origin, api, async () => Response.json(live), noDelay);
  assert.deepEqual(directory, { navigationOnly: false, items: [] });
  assert.deepEqual(data, live);
  assert.equal(buildSnapshot(origin, data.products, directory.navigationOnly).navigationOnly, undefined);
  const xml = buildSitemap(origin, saved.slice(0, 1));
  await assert.rejects(buildCatalogue(origin, api, suspended(xml, 403), noDelay), /HTTP 403/);
  await assert.rejects(buildCatalogue("https://example.com", api, suspended(xml), noDelay), /HTTP 503/);
  await assert.rejects(buildCatalogue(origin, api, suspended(xml.split("</urlset>")[0]), noDelay), /Invalid production/);
  const missing = buildSitemap(origin, [{ id: "0".repeat(24) }]);
  await assert.rejects(buildCatalogue(origin, api, suspended(missing), noDelay), /Incomplete saved/);
});

test("browse-only documents bypass the opening and preserve canonical product aliases", async () => {
  const product = saved.find(p => p.slug);
  const xml = buildSitemap(origin, [product]);
  const { data, directory } = await buildCatalogue(origin, api, suspended(xml, 502), noDelay);
  assert.deepEqual(directory.items.map(item => item.id), [product.id]);
  assert.equal(directory.items[0].slug, product.slug);
  const snapshot = buildSnapshot(origin, data.products, directory.navigationOnly);
  const out = await mkdtemp(path.join(tmpdir(), "gymdrobe-outage-"));
  const source = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const css = '<link rel="stylesheet" href="/app.css">';
  const template = source.replace("</head>", '<script data-home-styles>test()</script><noscript>' + css + '</noscript></head>');
  try {
    await writeStorefrontDocuments({ directory: out, snapshot, template });
    for (const file of ["index.html", "shop", "brands", "storefront-shell.html", "404.html",
      "product/" + product.id, "product/" + product.slug]) {
      const html = await readFile(path.join(out, file), "utf8");
      assert.match(html, /<head><script>window\.__GYMDROBE_NAVIGATION_ONLY__ = true;<\/script>/);
      assert.ok(html.includes(css));
      assert.equal(html.includes("data-saved-entrance"), file === "index.html");
      if (file === "index.html") {
        assert.match(html, /THE WORKOUT EDIT/);
        assert.match(html, /women-hoodie-432\.webp/);
        assert.doesNotMatch(html, /href="\/(checkout|cart)"/);
      }
      assert.doesNotMatch(html, /data-home-boot|data-home-styles|gymdrobe-opening|gymdrobe-shop-preview/);
      if (file.startsWith("product/")) {
        assert.ok(html.includes('rel="canonical" href="' + origin + "/product/" + product.id + '"'));
        assert.match(html, /Ordering is temporarily paused/);
        assert.doesNotMatch(html, /"(offers|price|availability|stock)":/);
      }
    }
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test("saved and live home share navigation-only creative without transaction controls", async () => {
  const source = path => readFile(new URL("../src/" + path, import.meta.url), "utf8");
  for (const path of ["pages/Home.jsx","components/OutageDirectory.jsx"]) {
    assert.match(await source(path), /<HomeEditorial/);
  }
  for (const path of ["components/HomeEditorial.jsx","components/CampaignRail.jsx","components/BrowseHeader.jsx"]) {
    assert.doesNotMatch(await source(path), /useAuth\(|useStore\(|addToCart\(|buyNow\(|\/checkout|\/cart\b/);
  }
});

test("direct visits to new discovery pages load the storefront document", async () => {
  const {routes} = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url),"utf8"));
  for (const page of ["/play", "/find-gear"]) {
    const match = routes.find(route => route.src && route.dest && new RegExp(route.src).test(page));
    assert.equal(match?.dest, "/storefront-shell.html");
  }
});
