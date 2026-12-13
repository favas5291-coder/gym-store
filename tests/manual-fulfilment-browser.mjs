// Run from the frontend root using the same replica set and Playwright setup
// as partner-import-browser.mjs. No external order, payment or website request.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium, webkit } from "playwright";
import { startMarketplaceFixture } from "./marketplace-fixture.mjs";

const backend = path.resolve(
  process.env.GYMDROBE_MARKETPLACE_BACKEND_DIR || "../partner-api",
);
process.env.GYMDROBE_MARKETPLACE_BACKEND_DIR = backend;
process.env.PARTNER_IMPORT_ENABLED = "true";
process.env.PARTNER_IMPORT_KEY = randomBytes(32).toString("hex");
const req = createRequire(path.join(backend, "package.json"));
const documents = new Map();
req("./utils/partner/access").read = async (source, href) => {
  const url = new URL(href, source.origin);
  assert.ok(documents.has(url.href), "No live brand requests allowed");
  return {
    buffer: Buffer.from(JSON.stringify(documents.get(url.href))),
    type: "application/json",
    url: url.href,
  };
};
const f = await startMarketplaceFixture({ port: 49406 });
const { Connection, Listing } = req("./models/PartnerImport");
const { shopify } = req("./utils/partner/adapters");
const { normalized } = req("./utils/partner/product");
const { snapshot } = req("./utils/partner/inventory");
const Supplier = req("./models/Supplier");
const manualPath = "/api/admin/manual-fulfilment";
const output =
  process.env.GYMDROBE_MANUAL_EVIDENCE || "test-results/manual-fulfilment";
async function sample(n, brand, title, price, mrp, picture) {
  const origin = "https://brand-" + n + ".example.com";
  const { insertedId: supplier } = await Supplier.collection.insertOne({
    name: brand,
    status: "active",
    verification: { status: "verified" },
    fulfillment: { dispatchToCustomer: true },
  });
  const connection = await Connection.create({
    supplier,
    origin,
    brand,
    name: brand,
    platform: "shopify",
    priceMode: "smart99",
    currency: "INR",
    dispatchConfirmed: true,
    repairEnabled: true,
    autoPublish: true,
    interval: 5,
    lastSuccess: new Date(),
  });
  const resource = {
    id: n,
    title,
    product_type: "Hoodies",
    vendor: brand,
    handle: "training-hoodie",
    options: [{ name: "Size" }, { name: "Colour" }],
    images: [{ src: origin + "/" + picture }],
    variants: [
      {
        id: n + 100,
        sku: "EXAMPLE-" + n,
        option1: "M",
        option2: "Black",
        price,
        mrp,
        inventory_quantity: 8,
        available: true,
      },
    ],
  };
  const source = shopify(resource, connection);
  documents.set(new URL(source.inventoryUrl, origin).href, {
    product: resource,
  });
  const { fields, pricingDetails } = normalized(source, connection);
  const listing = new Listing({
    externalId: String(n),
    connection: connection._id,
    canonical: source.url,
    source,
    pricingDetails,
    publicationState: "published",
    lastVerified: new Date(),
    inventory: snapshot(fields).inventory,
  });
  const product = await f.Product.create({
    ...fields,
    slug: "partner-" + n,
    sku: "GD-P-" + n,
    supplier,
    partnerListing: listing._id,
    isActive: true,
    meeshoProductLink: source.url,
  });
  listing.product = product._id;
  await listing.save();
  return { product, listing, source, resource };
}
let browser, server;
try {
  const hoodie = await sample(
    8311,
    "Motion Supply",
    "Raw Wash Hoodie",
    1699,
    2199,
    "men-hoodie-432.webp",
  );
  const layer = await sample(
    8312,
    "Field Studio",
    "Core Training Hoodie",
    1199,
    1599,
    "women-hoodie-432.webp",
  );
  const getQuote = (paymentMethod) =>
    fetch(f.apiURL + "/payments/checkout/quote", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + f.token(f.customer),
      },
      body: JSON.stringify({
        checkoutToken: randomUUID(),
        paymentMethod,
        deliveryMethod: "standard",
        shippingAddress: f.fixtures.shippingAddress,
        items: [
          {
            id: hoodie.product.id,
            quantity: 1,
            selectedSize: "M",
            selectedColor: "Black",
          },
        ],
      }),
    });
  const quote = await getQuote("cod-partial");
  const error = await quote.json();
  assert.equal(quote.status, 409);
  assert.equal(error.code, "MANUAL_PREPAID_REQUIRED");
  console.log("PASS unsupported COD blocked before taking payment");
  const prepaid = await getQuote("razorpay");
  assert.equal((await prepaid.json()).quote.prepaidOnly, true);
  const paid = await f.paidOrder(hoodie.product.id, {
    legacyProductId: layer.product.id,
  });
  assert.equal(paid.payment.status, "paid");
  assert.equal(paid.items.length, 2);
  console.log(
    "PASS controlled prepaid purchase with two brands",
    paid.status,
    paid.pricing.finalTotal,
  );
  const privateOrder = await f.Order.findById(paid._id)
    .select("+items.sourcing")
    .lean();
  const item = privateOrder.items.find(
    (v) => String(v.product) === hoodie.product.id,
  );
  assert.equal(item.sourcing.manualRetail, true);
  assert.equal(item.sourcing.sourceUnitPaise, 169900);
  assert.equal(String(item.sourcing.variantId), "8411");
  assert.equal(item.price, 1799);
  const customerOrder = async () => {
    const response = await fetch(f.apiURL + "/orders/" + paid.id, {
      headers: {
        Authorization: "Bearer " + f.token(f.customer),
      },
    });
    assert.equal(response.status, 200);
    assert.doesNotMatch(
      await response.text(),
      /manualRetail|sourceUnitPaise|partnerListing|meeshoProductLink|EXAMPLE-ORDER/,
    );
  };
  await customerOrder();
  // Simulate a verified price change and a stock-out in the second brand.
  await Listing.updateOne(
    { _id: layer.listing._id },
    {
      $set: {
        "source.variants.0.sourcePrice": 1249,
        "source.variants.0.availability": false,
        "source.variants.0.stock": 0,
        "inventory.state": "out",
        lastVerified: new Date(),
      },
    },
  );
  const monitor = req("./utils/partner/manualMonitor");
  await monitor.tick();
  await monitor.tick();
  // Isolate our newly mounted API from the shared marketplace test fixture.
  const express = req("express");
  const app = express();
  app.use(express.json());
  app.use(manualPath, req("./routes/manualFulfilment"));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + manualPath;
  const request = (path = "", user = f.admin, payload) =>
    fetch(base + path, {
      headers: {
        "Content-Type": "application/json",
        ...(user ? { Authorization: "Bearer " + f.token(user) } : {}),
      },
      ...(payload ? { method: "PATCH", body: JSON.stringify(payload) } : {}),
    });
  assert.equal((await request("", null)).status, 401);
  assert.equal((await request("", f.customer)).status, 403);
  const list = async (filter = "open") => {
    const result = await request("?filter=" + filter);
    assert.equal(result.status, 200);
    return (await result.json()).items;
  };
  const open = await list();
  assert.equal(open.length, 2);
  const alertRows = await list("urgent");
  assert.equal(alertRows.length, 1);
  assert.equal(alertRows[0].name, layer.source.name);
  assert.equal(alertRows[0].currentPrice, 1249);
  assert.equal(alertRows[0].availability, "unavailable");
  assert.equal(alertRows[0].sourcePrice, 1199);
  assert.ok(alertRows[0].alerts.length >= 2);
  console.log(
    "PASS admin-only multi-brand queue, unique lines, urgent stock alert and sourcing privacy",
  );
  const engine =
    process.env.GYMDROBE_PARTNER_BROWSER === "webkit" ? webkit : chromium;
  browser = await engine.launch({
    executablePath:
      (engine === webkit
        ? process.env.GYMDROBE_WEBKIT_PATH
        : process.env.GYMDROBE_CHROMIUM_PATH) || undefined,
  });
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 1440, height: 980 },
  });
  await context.addInitScript((token) => {
    localStorage.setItem("gymdrobe-auth-token", token);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value) => {
          window.testCopy = value;
        },
      },
    });
  }, f.token(f.admin));
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === f.url) {
      if (url.pathname.startsWith(manualPath)) {
        const response = await route.fetch({
          url: base + url.pathname.slice(manualPath.length) + url.search,
        });
        return route.fulfill({ response });
      }
      return route.continue();
    }
    if (
      ["men-hoodie-432.webp", "women-hoodie-432.webp"].includes(
        url.pathname.slice(1),
      ) &&
      route.request().resourceType() === "image"
    )
      return route.fulfill({
        path: "public/media/campaign/" + url.pathname.slice(1),
        contentType: "image/webp",
      });
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await fs.mkdir(output, { recursive: true });
  await page.goto(f.url + "/admin/manual-fulfilment", {
    waitUntil: "domcontentloaded",
  });
  const heading = page.getByRole("heading", {
    name: "Manual fulfilment",
    exact: true,
  });
  const cards = page.locator(".mf-item");
  const card = cards.filter({ hasText: hoodie.source.name });
  const button = (root, name) =>
    root.getByRole("button", { name, exact: true });
  const capture = async (suffix, width, height) => {
    await page.setViewportSize({ width, height });
    await heading.waitFor();
    await page.evaluate(async () => {
      await document.fonts.ready;
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(500);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.screenshot({
      path: path.join(
        output,
        "manual-" + engine.name() + "-" + suffix + ".png",
      ),
      fullPage: true,
      animations: "disabled",
    });
  };
  await card.waitFor();
  assert.equal(await cards.count(), 2);
  const link = new URL(
    await card
      .getByRole("link", { name: "Open original product" })
      .getAttribute("href"),
  );
  assert.equal(link.origin + link.pathname, hoodie.source.url);
  assert.equal(link.searchParams.get("variant"), "8411");
  await capture("desktop", 1440, 980);
  await capture("mobile", 390, 844);
  await button(page, "Urgent").click();
  await card.waitFor({ state: "detached" });
  await cards.filter({ hasText: layer.source.name }).waitFor();
  assert.equal(await cards.count(), 1);
  await button(page, "Open").click();
  await card.waitFor();
  await button(card, "Copy delivery details").click();
  await page.waitForFunction(() => window.testCopy?.length > 0);
  const delivery = await page.evaluate(() => window.testCopy);
  assert.ok(delivery.includes(f.fixtures.shippingAddress.pincode));
  assert.doesNotMatch(delivery, /source|1699|1799|₹/i);
  await button(card, "Record purchase").click();
  const input = (name) => card.getByLabel(name, { exact: true });
  await input("Brand order number").fill("EXAMPLE-ORDER");
  await input("Purchase amount (₹)").fill("1699");
  await input("Brand shipping (₹)").fill("40");
  await input("Other expenses (₹)").fill("36");
  await capture("purchase", 390, 844);
  const save = async () => {
    const res = page.waitForResponse(
      (r) => r.request().method() === "PATCH" && r.url().includes(manualPath),
    );
    await button(card, "Save changes").click();
    assert.ok((await res).ok());
  };
  await save();
  await button(card, "Update details").waitFor();
  const was = open.find((r) => r.name === hoodie.source.name);
  const updated = (await list("all")).find((r) => r.id === was.id);
  assert.equal(updated.status, "Purchased");
  assert.equal(updated.version, was.version + 1);
  assert.equal(updated.actualContribution, 1799 - 1699 - 40 - 36);
  const update = {
    status: "Purchased",
    version: was.version,
    supplierOrderNumber: "EXAMPLE-ORDER",
    purchaseAmount: 1699,
    shippingCost: 40,
    expenses: 36,
  };
  assert.equal((await request("/" + was.id, f.customer, update)).status, 403);
  assert.equal((await request("/" + was.id, f.admin, update)).status, 409);
  await page.reload({ waitUntil: "domcontentloaded" });
  await button(card, "Update details").click();
  await card.getByRole("combobox", { name: "Status" }).selectOption("Shipped");
  await input("Courier").fill("Test Courier");
  await input("Tracking number").fill("TRACK-9876");
  await input("Tracking URL").fill("https://courier.example.com/track/9876");
  await input("Dispatch date").fill(new Date().toISOString().slice(0, 10));
  await save();
  const lines = await list("all");
  const shipped = lines.find((r) => r.id === was.id);
  assert.equal(shipped.status, "Shipped");
  assert.equal(shipped.trackingNumber, "TRACK-9876");
  assert.equal(shipped.supplierOrderNumber, "EXAMPLE-ORDER");
  assert.equal(shipped.actualContribution, updated.actualContribution);
  assert.equal(lines.find((r) => r.id !== was.id).status, alertRows[0].status);
  await customerOrder();
  assert.equal(
    (await f.Order.findById(paid.id)).pricing.finalTotal,
    paid.pricing.finalTotal,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS manual purchase, stale change protection, tracking, private costs and unchanged customer total",
    engine.name(),
  );
} finally {
  // Saving a tracking update triggers an asynchronous queue refresh. Drain
  // its intercepted fetch before Playwright disposes the request context.
  for (const context of browser?.contexts() ?? []) {
    await context.unrouteAll({ behavior: "wait" });
  }
  await browser?.close();
  if (server)
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  await f.close();
}
