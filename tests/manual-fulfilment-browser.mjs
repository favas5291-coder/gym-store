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
const f = await startMarketplaceFixture({ port: 19406 });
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
  // Demo gateway receipts must stay blocked. In this disposable loopback
  // replica only, simulate a reconciled non-demo order with the same payment.
  const demoRows = await list();
  assert.ok(demoRows.length && demoRows.every(row => !row.canClaim && !row.deliveryText && !row.sourceUrl));
  await f.Order.collection.updateOne({ _id: paid._id }, { $set: { "metadata.demo": false } });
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
  let brandOpens = 0;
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
    if (url.hostname === "brand-8311.example.com" && route.request().resourceType() === "document") {
      assert.equal(url.origin + url.pathname, hoodie.source.url);
      assert.equal(url.search, "?variant=8411");
      assert.equal(route.request().headers().referer, undefined);
      brandOpens++;
      return route.fulfill({ contentType: "text/html", body: "<h1>Simulated product</h1>" });
    }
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
  assert.equal(await button(card, "Open original product").count(), 0);
  assert.equal(await button(card, "Copy delivery details").count(), 0);
  const before = open.find((r) => r.name === hoodie.source.name);
  assert.equal(before.canClaim, true);
  assert.equal(before.sourceUrl, null);
  assert.equal(before.deliveryText, "");
  // Take over from Orders, then use the very same assignment from the queue.
  await page.goto(f.url + "/admin/orders", { waitUntil: "domcontentloaded" });
  await button(page, "Manage order").first().click();
  await button(card, "I'll order this myself").click();
  await card.getByText("Assigned to you", { exact: true }).waitFor();
  assert.equal(await cards.count(), 2);
  await card.screenshot({ path: path.join(output, "manual-orders-" + engine.name() + "-item.png"), animations: "disabled" });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({path: path.join(output, "manual-orders-" + engine.name() + ".png"), fullPage: true});
  const was = (await list("all")).find((r) => r.id === before.id);
  assert.equal(was.assignedToMe, true);
  assert.equal(was.version, before.version + 1);
  const colleague = await f.User.create({
    name: "Second operator", email: "other-operator@example.test",
    password: "Fixture-" + randomUUID(), role: "admin",
  });
  const competing = await request("/" + was.id, colleague);
  assert.equal(competing.status, 200);
  const otherView = (await competing.json()).item;
  assert.equal(otherView.canClaim, false);
  assert.equal(otherView.assignedToMe, false);
  assert.equal(otherView.sourceUrl, null);
  assert.equal(otherView.deliveryText, "");
  const staleClaim = await fetch(base + "/" + was.id + "/claim", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + f.token(colleague) },
    body: JSON.stringify({ version: before.version }),
  });
  assert.equal(staleClaim.status, 409);
  assert.equal((await request("/" + was.id, f.customer)).status, 403);
  console.log("PASS competing admin cannot see private link, copy delivery details or reuse a stale claim");
  assert.equal(was.brandProductId, "8311");
  assert.equal(was.mrpAtCheckout, 2199);
  const denied = await fetch(base + "/" + was.id + "/recheck", {
    method:"POST", headers:{"Content-Type":"application/json",Authorization:"Bearer "+f.token(colleague)},
    body:JSON.stringify({version:was.version}),
  });
  assert.equal(denied.status,409);
  await button(card,"Recheck stock and price").click();
  await card.getByText(/Brand checked ·/).first().waitFor({timeout:12000});
  await button(card,"Copy item details").click();
  await page.waitForFunction(()=>window.testCopy?.includes("EXAMPLE-8311"));
  const summary=await page.evaluate(()=>window.testCopy);
  assert.match(summary,/variant=8411/);
  assert(!summary.includes(f.fixtures.shippingAddress.phone));
  assert(!summary.includes(f.fixtures.shippingAddress.addressLine));
  console.log("PASS original checkout MRP, live recheck by claimant only and private item copy");
  const link = new URL(was.sourceUrl);
  assert.equal(link.origin + link.pathname, hoodie.source.url);
  assert.equal(link.searchParams.get("variant"), "8411");
  await button(card, "Copy product link").click();
  await page.waitForFunction((url) => window.testCopy === url, link.href);
  const tab = context.waitForEvent("page");
  await button(card, "Open original product").click();
  const destination = await tab;
  await destination.getByText("Simulated product").waitFor();
  assert.equal(await destination.evaluate(() => window.opener), null);
  assert.equal(brandOpens, 1);
  await destination.close();
  await page.bringToFront();
  await card.locator("xpath=..").getByRole("link", { name: /View this order/ }).click();
  await heading.waitFor();
  await card.getByText("Assigned to you", { exact: true }).waitFor();
  assert.equal((await list("all")).find(r => r.id === was.id).version, was.version);
  console.log("PASS order takeover shared across screens, selected variant, private link, no submission on open");
  await capture("desktop", 1440, 980);
  await capture("mobile", 390, 844);
  // Capture the entire mobile-width item without the fixed storefront header
  // covering the top of the card in a short viewport.
  await page.setViewportSize({ width: 390, height: 1800 });
  await card.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await card.screenshot({ path: path.join(output, "manual-" + engine.name() + "-item.png"), animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, "Urgent").click();
  await card.waitFor({ state: "detached" });
  await cards.filter({ hasText: layer.source.name }).waitFor();
  assert.equal(await cards.count(), 1);
  await button(page, "Open").click();
  await card.waitFor();
  await button(card, "Copy delivery details").click();
  await page.waitForFunction(pin => window.testCopy?.includes(pin), f.fixtures.shippingAddress.pincode);
  const delivery = await page.evaluate(() => window.testCopy);
  assert.ok(delivery.includes(f.fixtures.shippingAddress.pincode));
  assert.doesNotMatch(delivery, /source|1699|1799|₹/i);
  await button(card, "Report a problem").click();
  await card.getByRole("combobox", {name: "Status"}).selectOption("Supplier stock issue");
  await button(card, "Cancel").click();
  await button(card, "Record supplier order").click();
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
  const updated = (await list("all")).find((r) => r.id === was.id);
  assert.equal(updated.status, "Purchased");
  assert.ok(Date.parse(updated.purchasedAt));
  assert.equal(updated.sourceUrl, null);
  assert.equal(updated.canClaim, false);
  assert.equal(await button(card, "Open original product").count(), 0);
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
  // The second brand sold out. A receipt already obtained by the assigned
  // operator can be reconciled without exposing links or ordering again.
  const secondCard = cards.filter({ hasText: layer.source.name });
  await button(secondCard, "I'll order this myself").click();
  await button(secondCard, "Submitted, waiting for confirmation").click();
  await button(secondCard, "Lock for receipt").click();
  await secondCard.getByText("Check supplier receipt", { exact: true }).waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await button(secondCard, "Record existing receipt").click();
  for (const name of ["Open original product", "Copy delivery details", "Release assignment"])
    assert.equal(await button(secondCard, name).count(), 0);
  await secondCard.getByLabel("Brand order number").fill("EXAMPLE-ORDER-LAYER");
  await secondCard.getByLabel("Purchase amount (₹)").fill("1199");
  const acknowledgement = secondCard.getByRole("checkbox", { name: /existing brand receipt/ });
  assert.equal(await acknowledgement.isChecked(), false);
  await acknowledgement.check();
  await page.setViewportSize({ width: 390, height: 2400 });
  await secondCard.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await secondCard.screenshot({
    path: path.join(output, "manual-" + engine.name() + "-reconcile.png"),
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await button(secondCard, "Save changes").click();
  await button(secondCard, "Update details").waitFor();
  const reconciled = (await list("all")).find(r => r.id === alertRows[0].id);
  assert.equal(reconciled.supplierOrderNumber, "EXAMPLE-ORDER-LAYER");
  assert.equal(reconciled.status, "Purchased");
  assert.equal(brandOpens, 1);
  await customerOrder();
  console.log("PASS receipt-only review survives reload and reconciles an unavailable option privately");
  // Exercise exceptional presentation states against controlled responses.
  // No writes below this point leave the browser.
  const latest = await fetch(f.apiURL + "/orders/admin/orders/" + paid.id, {
    headers: { Authorization: "Bearer " + f.token(f.admin) },
  });
  const detail = await latest.json();
  assert.ok(detail.order);
  const supplierUrl = "https://supply.example.com/products/protein?weight=500g&flavour=cocoa";
  const legacy = {
    ...was, name: "Classic Protein", brand: "Nutrition Studio", sku: "PROTEIN-CA-500",
    sizeLabel: "Weight", size: "500 g", colorLabel: "Flavour", color: "Cocoa",
    sourceDomain: "supply.example.com", sourceUrl: supplierUrl, selectedOptionConfirmed: false,
    linkSource: "current-product", canRelease: true, image: "",
  };
  const uncertain = {
    ...before, name: "Replacement pending", id: "second", canClaim: false, canRelease: false,
    status: "Purchase reconciliation", purchaseState: "Purchase reconciliation",
    sourceUrl: null, deliveryText: "", alerts: ["Supplier response unknown. Do not purchase again."],
  };
  const waiting = { ...before, id: "waiting", name: "Sweatpants", waitUntil: new Date(Date.now() + 60000).toISOString(),
    purchaseState: "Waiting for takeover" };
  const mockItems = [legacy, uncertain, waiting];
  const saved = [];
  let stale = false;
  await page.route("**/api/admin/manual-fulfilment**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== "GET") {
      saved.push({ path, body: route.request().postDataJSON() });
      Object.assign(legacy, {
        assignedToMe: false, assignedTo: null, canRelease: false, sourceUrl: null, deliveryText: "",
        purchaseState: "Automatic purchasing", version: was.version + 1, allowedStatuses: [],
      });
      return route.fulfill({ json: { success: true } });
    }
    const item = stale ? { ...legacy, version: legacy.version + 1, sourceUrl: null, assignedToMe: false } : legacy;
    return route.fulfill({ json: { success: true, ...(path === manualPath ?
      { total: mockItems.length, pages: 1, page: 1, items: mockItems } : { item }) } });
  });
  await page.route("**/api/orders/admin/orders/*", route => route.fulfill({ json: {
    ...detail, order: { ...detail.order, items: mockItems.map((purchase, index) => ({
      ...detail.order.items[index % 2], sourcing: { purchase },
    })) },
  }}));
  const older = cards.filter({ hasText: "Classic Protein" });
  for (const screen of ["manual-fulfilment", "orders"]) {
    await page.goto(f.url + "/admin/" + screen, { waitUntil: "domcontentloaded" });
    if (screen === "orders") await button(page, "Manage order").first().click();
    await older.getByText(/Older order/).waitFor();
    await older.getByText("Select these options on the brand site").waitFor();
    await page.getByText(/Time to take over/).waitFor();
    assert.match(await older.innerText(), /Weight · 500 g \/ Flavour · Cocoa/);
    assert.equal(await cards.filter({hasText: "Replacement pending"}).getByRole("button").count(), 0);
    await button(older, "Copy product link").click();
    await page.waitForFunction(url => window.testCopy === url, supplierUrl);
    await button(older, "Release assignment").click();
    await button(older, "Keep assignment").click();
    assert.equal(saved.length, 0);
    if (screen === "manual-fulfilment") {
      stale = true;
      await button(older, "Copy delivery details").click();
      await older.getByText(/assignment or product details changed/).waitFor();
      assert.equal(await page.evaluate(() => window.testCopy), supplierUrl);
      stale = false;
    }
  }
  await button(older, "Release assignment").click();
  await button(older, "No order submitted · Release").click();
  await older.getByText("Automatic purchasing", {exact:true}).waitFor();
  assert.deepEqual(saved, [{path: manualPath + "/" + legacy.id + "/release",
    body: { version: was.version, confirmed: true }}]);
  assert.equal(brandOpens, 1);
  console.log("PASS simulated older non-Shopify links, exact weight and flavour, countdown, release confirmation, stale or uncertain claims");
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
