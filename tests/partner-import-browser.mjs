import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { chromium, webkit } from "playwright";
import { startMarketplaceFixture } from "./marketplace-fixture.mjs";
const backend = path.resolve(
  process.env.GYMDROBE_MARKETPLACE_BACKEND_DIR || "../partner-api",
);
const require = createRequire(path.join(backend, "package.json"));
process.env.PARTNER_IMPORT_ENABLED = "true";
process.env.PARTNER_IMPORT_KEY = crypto.randomBytes(32).toString("hex");
const data = require(path.join(backend, "tests/fixtures/marketplace-data.cjs"));
const origin = "https://authorized-fixture.gymdrobe.com";
const row = {
  id: "training-shirt",
  name: data.draft.name,
  brand: data.draft.brand,
  category: data.draft.category,
  images: [origin + "/shirt.webp"],
  url: "/products/training-shirt",
  currency: "INR",
  sourcePrice: 999,
  mrp: 1499,
  stock: 12,
  inventoryUrl: "/inventory/training-shirt",
  fulfillmentReady: true,
  commercialDetails: data.draft,
  variants: [
    {
      size: "M",
      color: "Black",
      sku: "TRAIN-M",
      sourcePrice: 999,
      regularPrice: 1299,
      stock: 12,
      supplierCost: 500,
      taxRateBps: 0,
    },
  ],
};
const catalogue = Array.from({ length: 30 }, (_, i) => {
  if (!i) return row;
  const id = "style-" + i;
  const variants = ["M", "L"].map((size) => ({
    ...row.variants[0],
    size,
    sku: id + "-" + size,
  }));
  return {
    ...row,
    id,
    name: "Training style " + i,
    url: "/products/" + id,
    inventoryUrl: "/inventory/" + id,
    variants,
  };
});
row.variants.push({
  ...row.variants[0],
  size: "L",
  stock: 0,
  availability: false,
  sku: "TRAIN-L",
});
delete catalogue[29].supplierCost;
for (const v of catalogue[29].variants) delete v.supplierCost;
let largeCatalogue = true;
const sourceReader = async (_source, url) => {
  const testUrl = new URL(url, origin);
  assert.equal(testUrl.origin, origin);
  if (testUrl.pathname === "/robots.txt")
    return { buffer: Buffer.from("User-agent: *\nAllow: /\n"), type: "text/plain", url: testUrl.href };
  if (testUrl.pathname === "/")
    return {
      buffer: Buffer.from(
        '<link rel="product-feed" href="/partner-catalogue">',
      ),
      type: "text/html",
      url: origin,
    };
  const result = testUrl.pathname.startsWith("/inventory/")
    ? catalogue.find((item) => item.inventoryUrl === testUrl.pathname)
    : !largeCatalogue
      ? { products: [row] }
      : testUrl.pathname === "/page3"
        ? { products: catalogue.slice(19), total: 30 }
        : testUrl.pathname === "/page2"
          ? { products: catalogue.slice(9, 20), next: "/page3", total: 30 }
          : { products: catalogue.slice(0, 10), next: "/page2", total: 30 };
  return {
    buffer: Buffer.from(JSON.stringify(result)),
    type: "application/json",
    url: testUrl.href,
  };
};
require(path.join(backend, "utils/partner/access.js")).read = sourceReader;
const f = await startMarketplaceFixture();
let browser;
try {
  const M = require(path.join(backend, "models/PartnerImport"));
  const { tick } = require(path.join(backend, "utils/partner/worker"));
  await Promise.all(Object.values(M).map((m) => m.createIndexes()));
  const invite = await f.S.createAccount(f.admin, {
    email: "partner-fixture@example.test",
    business: data.business("Authorized Fixture Supplier"),
    terms: data.terms,
  });
  await f.S.activate(null, {
    code: invite.invitationCode,
    name: "Test supplier",
    password: "Fixture-Supplier-Only-123",
    acceptTerms: true,
    termsDigest: invite.account.termsDigest,
  });
  const a = await f.S.M.Account.findById(invite.account.id);
  await f.S.setStatus(f.admin, a.id, {
    revision: a.__v,
    status: "active",
    reason: "Authorized controlled fixture",
  });
  const api = async (route, body, actor = f.admin, method) => {
    const r = await fetch(f.apiURL + route, {
      method: method || (body ? "POST" : "GET"),
      headers: {
        "Content-Type": "application/json",
        ...(typeof actor === "string"
          ? { "X-GymDrobe-Guest": actor }
          : actor
            ? { Authorization: "Bearer " + f.token(actor) }
            : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, data: await r.json() };
  };
  assert.equal((await api("/admin/partner-imports", null, null)).status, 401);
  assert.equal(
    (await api("/admin/partner-imports", null, f.customer)).status,
    403,
  );
  const useWebKit = process.env.GYMDROBE_PARTNER_BROWSER === "webkit";
  const engine = useWebKit ? webkit : chromium;
  browser = await engine.launch({
    executablePath:
      (useWebKit
        ? process.env.GYMDROBE_WEBKIT_PATH
        : process.env.GYMDROBE_CHROMIUM_PATH) || undefined,
  });
  console.log("Mobile browser emulation:", engine.name());
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await ctx.addInitScript(
    (t) => localStorage.setItem("gymdrobe-auth-token", t),
    f.token(f.admin),
  );
  const page = await ctx.newPage();
  await fs.mkdir("test-results/partner", { recursive: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(f.url + "/admin/brands");
    const nav = page.getByRole("navigation", { name: "Admin quick access" });
    const link = nav.getByRole("link", { name: "AI Brand Importer" });
    await link.waitFor();
    const labels = (await nav.getByRole("link").allTextContents()).map((s) =>
      s.trim(),
    );
    const i = labels.indexOf("Suppliers");
    assert.deepEqual(labels.slice(i, i + 3), [
      "Suppliers",
      "AI Brand Importer",
      "Fitness Kits",
    ]);
    await link.click();
    await page.getByLabel("Official brand website").waitFor();
    await page.reload();
    await page.getByLabel("Official brand website").waitFor();
    assert.equal(await link.getAttribute("aria-current"), "page");
    await page.evaluate(() => document.fonts.ready);
    const positions = await nav
      .getByRole("link")
      .evaluateAll((links) => links.map((a) => a.getBoundingClientRect().top));
    assert.ok(
      Math.abs(positions[i] - positions[i + 1]) < 4,
      "Importer must sit beside Suppliers",
    );
    await page.screenshot({
      path:
        "test-results/partner/navigation-" +
        engine.name() +
        "-" +
        width +
        ".png",
    });
    await page.goto(f.url + "/admin/brands");
    await page
      .locator(".gd-brand-admin")
      .getByRole("link", { name: "AI Brand Importer" })
      .click();
    await page
      .getByRole("heading", { name: "AI Brand Importer" })
      .waitFor();
  }
  console.log(
    "PASS Admin tools link order, active state, refresh and Brands shortcut at 1440 and 390 px.",
  );
  const previewRow = await f.Product.collection.insertOne({
    name:"Preview sample", brand:"Sample", category:"Socks", price:399,
    stock:0, isActive:false, catalogueOnly:true, partnerListing:f.admin._id,
    previewStatus:{pending:"price",expires:Date.now()+90000,options:[{state:"available"},{state:"sold"}]},
  });
  const admin = await ctx.newPage();
  await admin.goto(f.url + "/admin/products");
  const card = admin.locator("article.ap-product").filter({hasText:"Preview sample"});
  await card.getByText("Visible · Ordering paused").waitFor();
  await card.getByText("1 of 2 options").waitFor();
  assert.equal(await card.getByText("Restore").count(),0);
  await card.getByRole("link",{name:"Customer view"}).waitFor();
  const state = admin.locator('select:has(option[value="preview"])');
  await state.selectOption("hidden");
  await card.waitFor({state:"detached"});
  await state.selectOption("preview");
  await card.getByRole("link",{name:"Review verification"}).waitFor();
  await card.screenshot({path:"test-results/partner/preview.png"});
  await admin.close();
  await f.Product.deleteOne({_id:previewRow.insertedId});
  console.log("PASS preview visibility, brand availability, customer view and admin filters");
  await page.getByLabel("Official brand website").fill(origin);
  await page
    .getByRole("button", { name: "Import all products", exact: true })
    .first()
    .click();
  const supplierSelect = page.getByLabel("Supplier", { exact: true });
  await supplierSelect.selectOption({ index: 1 });
  const supplierChoice = await supplierSelect.inputValue();
  await page.getByLabel("Prices are in Indian rupees").check();
  await page.getByLabel("Supplier ships directly to customers").check();
  await page.getByLabel(/I confirm permission to list this brand/).check();
  await page.getByRole("button",{name:"Import and publish eligible products"}).waitFor();
  await page.getByLabel("Supplier ships directly to customers").uncheck();
  assert.equal(await page.getByRole("button",{name:"Import and publish eligible products"}).count(),0);
  await page.getByLabel("Prices are in Indian rupees").uncheck();
  await page.locator(".pi-brand-form summary").click();
  assert.equal(await page.getByLabel("Pricing method").inputValue(), "smart99");
  await page.getByLabel("Calculate markup on").selectOption("supplierCost");
  await page.getByLabel("Publish validated products").check();
  assert.equal(
    await page.getByLabel("Official brand website").inputValue(),
    origin,
  );
  await page.reload();
  await supplierSelect.locator('option').nth(1).waitFor({state:"attached"});
  assert.equal(await supplierSelect.inputValue(),supplierChoice);
  assert.equal(await page.getByLabel("Calculate markup on").inputValue(), "supplierCost");
  assert.equal(await page.getByLabel("Supplier ships directly to customers").isChecked(),false);
  await page.getByRole("button", { name: "Import all products", exact: true }).click();
  await page.getByRole("combobox", { name: "Connected brand" }).waitFor();
  await page.reload();
  await page.getByRole("combobox", { name: "Connected brand" }).waitFor();
  await page.close();
  // An empty pricing queue must not schedule or fetch a brand. A durable
  // handoff must be consumed exactly once, including after admin logout.
  assert.equal(await tick(sourceReader, "pricing"), false);
  assert.equal(await tick(sourceReader, "inventory"), true);
  const staged = await M.Job.findOne();
  assert.equal(staged.discovered, 0);
  assert.equal(staged.staged.rows.length, 10);
  assert.equal(await tick(sourceReader, "inventory"), false);
  assert.equal(await tick(sourceReader, "pricing"), true);
  const job = await M.Job.findOne();
  assert.equal(job.page, 1);
  assert.equal(job.published, 0);
  const unchanged = await f.Product.create({
    name: "Unrelated listing",
    brand: "Other",
    category: "T-shirt",
    price: 599,
    stock: 5,
    slug: "unrelated-fixture",
    sku: "UNRELATED",
    isActive: true,
  });
  await M.Job.updateOne({ _id: job._id }, { $set: { due: new Date(0) } });
  const interrupted = fork(
    new URL("./partner-interruption.mjs", import.meta.url),
    { stdio: ["ignore", "inherit", "inherit", "ipc"] },
  );
  const checkpoint = once(interrupted, "message");
  const exit = once(interrupted, "exit");
  interrupted.send({ dbName: M.Job.db.name });
  try {
    const result = await Promise.race([checkpoint, exit]);
    assert.equal(result[0], "checkpointed");
    const partial = await M.Job.findById(job._id);
    assert.equal(partial.status, "partial");
    assert.equal(partial.discovered, 10);
    assert.match(partial.scanError, /page two outage/);
  } finally {
    interrupted.kill("SIGKILL");
    await exit;
  }
  const tickToEnd = async (id) => {
    for (let i = 0; i < 10; i++) {
      const saved = await M.Job.findById(id);
      if (!saved.active) return saved;
      await M.Job.updateOne({ _id: id }, { $set: { due: new Date(0) } });
      await tick(sourceReader, "inventory");
      await tick(sourceReader, "pricing");
    }
    throw Error("Job did not finish");
  };
  const j = await tickToEnd(job._id);
  assert.deepEqual(
    [j.discovered, j.expected, j.published, j.review, j.failed],
    [30, 30, 0, 30, 0],
    JSON.stringify(j.issues),
  );
  assert.match(
    (await M.Listing.findOne({ externalId: "style-29" })).problem,
    /supplier cost/i,
  );
  assert.equal(await f.Product.countDocuments({isActive:true}),1);
  const confirmPage = await ctx.newPage();
  await confirmPage.goto(f.url + "/admin/automatic-brand-importer");
  const approving = confirmPage.waitForResponse(r=>r.url().includes("/repair/apply"));
  await confirmPage.getByRole("button",{name:"Publish All Products to Store"}).click({timeout:10000});
  const approved = await approving;
  assert.equal(approved.status(),200,await approved.text());
  await confirmPage.close();
  const publishing = await M.Job.findOne({mode:"publish"});
  const released = await tickToEnd(publishing._id);
  assert.equal(released.published,29,JSON.stringify(released.issues));
  assert.equal(released.review,1);
  console.log("PASS Import All Products kept drafts private until Publish All Products to Store");
  const repeat = await api("/admin/partner-imports", { website: origin });
  const duplicate = await api("/admin/partner-imports", { website: origin });
  assert.equal(repeat.data.job, duplicate.data.job);
  const second = await tickToEnd(repeat.data.job);
  assert.deepEqual(
    [second.discovered, second.published, second.skipped, second.review],
    [30, 0, 29, 1],
  );
  assert.equal(await f.Product.countDocuments(), 30);
  assert.equal(await M.Listing.countDocuments(), 30);
  assert.equal((await f.Product.findById(unchanged._id)).stock, 5);
  const inv = "/admin/partner-imports/inventory";
  const syncSource = await M.Connection.findOne();
  const { migrate, digest } = require(
    path.join(backend, "utils/partner/inventory"),
  );
  const verification = "/admin/partner-imports/repair/verify";
  assert.equal((await api(verification, {source:syncSource.id}, f.customer)).status,403);
  const mrpPage = await ctx.newPage();
  await mrpPage.goto(f.url + "/admin/automatic-brand-importer");
  const advanced = (p) => p.locator("#brand-advanced > summary");
  await advanced(mrpPage).waitFor();
  assert.equal(await mrpPage.getByLabel("Official brand website").count(),0);
  assert.equal(await mrpPage.locator("#brand-advanced").evaluate(n => n.open),false);
  await mrpPage.getByLabel("Connected brand").selectOption("new");
  await mrpPage.getByLabel("Official brand website").waitFor();
  assert.equal(await mrpPage.locator("#brand-advanced").count(),0);
  await mrpPage.getByLabel("Connected brand").selectOption(syncSource.id);
  await advanced(mrpPage).click();
  await mrpPage.getByRole("button", {name:/Go to catalogue verification/}).click();
  await mrpPage.getByRole("button", {name:"Import all products"}).click();
  await mrpPage.getByText("Verifying MRPs", {exact:true}).waitFor();
  await mrpPage.close();
  const check = await M.Job.findOne({mode:"prepare",active:true});
  const finished = await tickToEnd(check._id);
  assert.equal(finished.mrpVerified,30);
  assert.equal(finished.published,0);
  assert.equal((await M.Connection.findById(syncSource._id)).mrpPolicy,undefined);
  const back = await ctx.newPage();
  await back.goto(f.url + "/admin/automatic-brand-importer");
  await advanced(back).click();
  await back.getByText(/Check complete. Confirm/).waitFor();
  await back.locator(".mrp-stats b").first().waitFor();
  assert.equal(await back.locator(".mrp-stats b").first().textContent(),"30");
  // Verify against live settings with a partial restock while an unapplied
  // MRP draft exists. Keep the unrelated missing-cost product unpublished.
  const liveButton = back.getByRole("button", {name:"Verify and Activate Eligible Products", exact:true});
  const activating = back.waitForResponse(r => r.url().includes("/repair/activate"));
  await liveButton.click();
  const liveAccepted = await activating;
  assert.equal(liveAccepted.status(),200,await liveAccepted.text());
  const liveQueued = await liveAccepted.json();
  assert.equal(liveQueued.scheduled,true);
  await back.getByRole("button", {name:"Verifying and activating eligible products…"}).waitFor();
  Object.assign(row.variants[1], {stock:2, availability:true});
  const liveCheck = await tickToEnd(liveQueued.job);
  assert.equal(liveCheck.mode, "activate");
  assert.equal(liveCheck.status, "completed");
  assert.equal(liveCheck.discovered, 30);
  assert.equal(liveCheck.outOfScope, 1);
  assert.equal(liveCheck.failed, 0);
  assert.equal(liveCheck.published, 0);
  assert.equal(liveCheck.activatedVariants, 1);
  const restocked = await f.Product.findOne({ name: row.name });
  assert.equal(restocked.variants.Black.L, 2);
  const liveQuote = await api("/payments/checkout/quote", {
    checkoutToken: crypto.randomUUID(), paymentMethod: "razorpay", deliveryMethod: "standard",
    shippingAddress: data.shippingAddress,
    items: [{id: restocked.id, quantity: 1, selectedSize: "L", selectedColor: "Black"}],
  }, f.customer);
  assert.equal(liveQuote.status, 200, JSON.stringify(liveQuote.data));
  Object.assign(row.variants[1], {stock:0, availability:false});
  const savedSource = await M.Connection.findById(syncSource._id);
  assert.equal(savedSource.mrpDraft.check, "complete");
  assert.equal(savedSource.mrpPolicy, undefined);
  await back.locator(".pub-activation-result").getByText(/Newly shoppable variants · 1/).waitFor();
  await liveButton.waitFor();
  console.log("PASS authorized live revalidation recovered one option, accepted its checkout quote and preserved the private preview.");
  await back.close();
  console.log("PASS private admin-only MRP verification after closing and reopening importer.");
  const team = "/admin/partner-imports/automation";
  assert.equal((await api(team, null, f.customer)).status, 403);
  const dashboard = await ctx.newPage();
  await dashboard.goto(f.url + "/admin/automation");
  await dashboard.getByText("Brand research & inventory manager", {exact:true}).waitFor();
  await dashboard.getByText("Pricing & listing manager", {exact:true}).waitFor();
  assert.equal(await dashboard.locator(".op-manager").first().locator("dd").nth(1).innerText(), "30");
  // These deterministic ticks run without a production scheduler heartbeat.
  assert.equal(await dashboard.getByText("Active", {exact:true}).count(), 0);
  await dashboard.close();
  assert.equal(syncSource.interval, 5);
  assert.ok(+syncSource.nextRun - +syncSource.lastSuccess <= 300000);
  assert.equal((await api(inv, null, f.customer)).status, 403);
  await M.Connection.updateOne(
    { _id: syncSource._id },
    { $set: { nextRun: new Date(0) } },
  );
  await migrate();
  catalogue[1].variants.forEach((v) => (v.stock = 0));
  await tick(sourceReader);
  const pendingSyncJob = await M.Job.findOne({ active: true });
  assert.ok(pendingSyncJob);
  await tickToEnd(pendingSyncJob._id);
  const sold = await api(inv + "?status=out");
  assert.equal(sold.status, 200, JSON.stringify(sold.data));
  assert.equal(sold.data.rows.length, 1);
  assert.equal(sold.data.stats.errors, 0);
  assert.equal(sold.data.stats.out, 1);
  assert.equal(sold.data.stats.partial, 1);
  assert.equal(sold.data.stats.unknown, 1);
  assert.equal(sold.data.stats.sold, 3);
  assert.equal(
    (await f.Product.findById(sold.data.rows[0].product._id)).stock,
    0,
  );
  const invPage = await ctx.newPage();
  await invPage.goto(f.url + "/admin/brands");
  await invPage.getByRole("link", { name: "Inventory Sync" }).click();
  await invPage
    .getByText("Monitored products", { exact: false })
    .first()
    .waitFor();
  await invPage.locator('select[aria-label="status"]').selectOption("out");
  await invPage.locator(".gd-inventory article").first().waitFor();
  assert.equal(await invPage.locator(".gd-inventory article").count(), 1);
  for (const width of [390, 1440]) {
    await invPage.setViewportSize({ width, height: 844 });
    assert.ok(
      await invPage.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await invPage.screenshot({
      path:
        "test-results/partner/inventory-" +
        engine.name() +
        "-" +
        width +
        ".png",
      fullPage: true,
    });
  }
  await invPage.close();
  const checkStock = async () => {
    const queued = await api(inv, { action: "all" });
    assert.equal(queued.data.count, 1);
    return tickToEnd((await M.Job.findOne({ active: true }))._id);
  };
  await checkStock();
  assert.equal(await M.Audit.countDocuments({ type: "sold-out" }), 1);
  catalogue[1].variants[0].stock = 3;
  await checkStock();
  assert.equal(
    (await f.Product.findById(sold.data.rows[0].product._id)).stock,
    3,
  );
  // The live revalidation restocked TRAIN-L, then the routine stock sync
  // restored the first option of style-1. Both events belong in the filter.
  assert.equal((await api(inv + "?status=restocked")).data.rows.length, 2);
  process.env.INVENTORY_REPORT_EMAIL = "inventory@example.test";
  let reports = 0;
  const report = () =>
    digest(Date.parse("2026-12-12T23:00:00Z"), async ({ text }) => {
      reports++;
      assert.match(text, /products.*30/i);
    });
  await Promise.all([report(), report()]);
  assert.equal(reports, 1);
  assert.equal((await M.Digest.findOne()).status, "sent");
  console.log(
    "PASS five-minute default, missed schedule recovery, sold-out filters, status totals, repeat suppression, restock and single daily digest.",
  );
  largeCatalogue = false;
  console.log(
    "PASS 30 unique products over three overlapping pages, 29 published, one missing-price draft, page-one checkpoint, double submission, 29 already listed on repeat and unrelated stock preserved.",
  );
  const product = await f.Product.findOne({ name: row.name });
  assert.equal(product.variantPrices[0].customerUnitAmount, 59900);
  const reopened = await ctx.newPage();
  await reopened.goto(f.url + "/admin/automatic-brand-importer");
  await advanced(reopened).click();
  await reopened.locator(".pub-grid h4").first().waitFor();
  assert.equal(await reopened.locator(".pub-totals b").first().innerText(), "30");
  const history = reopened.getByText("Import history", { exact: true });
  await history.evaluate((node) => node.scrollIntoView({block:"center", behavior:"instant"}));
  await history.tap();
  await reopened.getByText(/29 newly published/).waitFor();
  assert.ok(
    await reopened.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await fs.mkdir("test-results/partner", { recursive: true });
  await reopened.screenshot({
    path: useWebKit
      ? "test-results/partner/admin-webkit.png"
      : "test-results/partner/admin-mobile.png",
    fullPage: true,
  });
  const shopper = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const shop = await shopper.newPage();
  await shop.goto(f.url + "/shop?search=" + encodeURIComponent(row.brand));
  await shop.getByRole("link", { name: row.name, exact: true }).first().click();
  await shop.getByRole("button", { name: "Size M", exact: true }).click();
  await shop.locator(".detail-price .gd-reference").getByText("53% OFF").waitFor({timeout:7000});
  assert.equal(
    await shop
      .getByRole("button", { name: /Size L, unavailable/i })
      .isDisabled(),
    true,
  );
  await shop
    .getByRole("button", { name: /add to (cart|bag)/i })
    .first()
    .click();
  await shop.goto(f.url + "/cart");
  await shop.getByText(row.name, { exact: true }).first().waitFor();
  await shop.screenshot({ path: "test-results/partner/shopper-cart.png" });
  console.log(
    "PASS mobile brand search, product page, sold-out L disabled, Black M added to cart.",
  );
  await shopper.close();
  const pricing = await ctx.newPage();
  await pricing.goto(f.url + "/admin/brands");
  await pricing.getByRole("link", { name: "Pricing Automation" }).click();
  await pricing.getByRole("button",{name:"Preview automatic offers"}).click();
  await pricing.getByRole("button",{name:"Apply Automatic Offers to All Imported Products"}).waitFor();
  await pricing.getByRole("button", { name: "Preview price changes" }).click();
  await pricing
    .getByRole("button", {
      name: "Apply Smart Pricing to All Imported Products",
    })
    .waitFor();
  for (const width of [390, 1440]) {
    await pricing.setViewportSize({ width, height: 844 });
    await pricing.evaluate(()=>window.scrollTo(0,0));await pricing.waitForTimeout(450);
    assert.ok(
      await pricing.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await pricing.screenshot({
      path:
        "test-results/partner/pricing-" + engine.name() + "-" + width + ".png",
      fullPage: true,
    });
  }
  assert.equal((await f.Product.findById(product._id)).price, 599);
  await ctx.close();
  const connection = await M.Connection.findOne();
  const secret = crypto.randomBytes(32).toString("hex");
  const { encrypt } = require(path.join(backend, "utils/partner/access.js"));
  await M.Connection.updateOne(
    { _id: connection._id },
    { $set: { webhookKey: encrypt(secret, origin) } },
  );
  const stamp = String(Math.floor(Date.now() / 1000)),
    payload = JSON.stringify({ event: "inventory.changed" });
  const sig = crypto
    .createHmac("sha256", secret)
    .update(stamp + "." + payload)
    .digest("hex");
  const deliver = (signature) =>
    fetch(f.apiURL + "/partner-events/" + connection._id, {
      method: "POST",
      body: payload,
      headers: {
        "Content-Type": "application/json",
        "x-partner-timestamp": stamp,
        "x-partner-signature": signature,
      },
    });
  assert.equal((await deliver("")).status, 401);
  for (let attempt = 0; attempt < 2; attempt++)
    assert.equal((await deliver(sig)).status, 200);
  assert.equal(
    await M.Receipt.countDocuments({ connection: connection._id }),
    1,
  );
  assert.equal((await M.Connection.findById(connection._id)).pendingSync, true);
  console.log(
    "PASS unsigned webhook rejected, signed delivery scheduled a refresh, replay acknowledged once.",
  );
  const reqBody = (method) => ({
    checkoutToken: crypto.randomUUID(),
    paymentMethod: method,
    deliveryMethod: "standard",
    shippingAddress: data.shippingAddress,
    items: [
      {
        id: String(product._id),
        quantity: 1,
        selectedSize: "M",
        selectedColor: "Black",
      },
    ],
  });
  const guest = await api("/payments/guest-session", {}, null);
  assert.equal(guest.status, 201, JSON.stringify(guest.data));
  for (const actor of [f.customer, guest.data.guestToken]) {
    for (const method of ["razorpay", "cod-partial"]) {
      const body = reqBody(method),
        start = await api("/payments/razorpay/order", body, actor);
      assert.equal(start.status, 200, JSON.stringify(start.data));
      const proof = {
        ...f.gateway.capture(start.data.razorpayOrderId),
        checkoutToken: body.checkoutToken,
      };
      for (let n = 0; n < 2; n++) {
        const verify = await api("/payments/razorpay/verify", proof, actor);
        assert.equal(verify.status, 200, JSON.stringify(verify.data));
      }
      const order = await f.Order.findOne({
        checkoutToken: body.checkoutToken,
      });
      assert.equal(order.items[0].price, 599);
      assert.equal(order.items[0].brandListPaise,129900);
      assert.equal(
        await f.S.M.Entitlement.countDocuments({ order: order._id }),
        1,
      );
      assert.equal(
        (await f.S.M.Entitlement.findOne({ order: order._id })).pendingAmount,
        50000,
      );
      assert.equal(
        await f.S.M.Fulfilment.countDocuments({ order: order._id }),
        1,
      );
      console.log(
        JSON.stringify({
          method,
          guest: typeof actor === "string",
          selling: order.items[0].price,
          total: order.pricing.finalTotal,
          paid: order.payment.amountPaid,
          due: order.payment.amountDue,
          supplierPayablePaise: 50000,
          duplicateCallbackEffects: 0,
        }),
      );
    }
  }
  assert.equal((await f.Product.findById(product._id)).variants.Black.M, 8);
  const pending = reqBody("razorpay");
  const accepted = await api("/payments/razorpay/order", pending, f.customer);
  assert.equal(accepted.status, 200);
  const captured = {
    ...f.gateway.capture(accepted.data.razorpayOrderId),
    checkoutToken: pending.checkoutToken,
  };
  row.variants[0].stock = 0;
  const blocked = await api(
    "/payments/razorpay/order",
    reqBody("razorpay"),
    f.customer,
  );
  assert.equal(blocked.status, 409);
  assert.equal(f.gateway.orders.size, 5);
  for (let n = 0; n < 2; n++) {
    const review = await api("/payments/razorpay/verify", captured, f.customer);
    assert.equal(review.status, 409, JSON.stringify(review.data));
  }
  const cancelled = await f.Order.findOne({
    checkoutToken: pending.checkoutToken,
  });
  assert.equal(cancelled.status, "cancelled");
  const entries = await f.S.M.Entitlement.find({ order: cancelled._id });
  assert.equal(entries.length, 1);
  await f.F.earnings(f.admin, String(a._id));
  const reversed = await f.S.M.Entitlement.findById(entries[0]._id);
  assert.equal(reversed.targetAmount, 0);
  assert.equal(reversed.pendingAmount, 0);
  assert.equal(reversed.paidAmount, 0);
  assert.equal((await f.Product.findById(product._id)).variants.Black.M, 8);
  console.log(
    "PASS stock lost after capture enters cancellation and refund review, with duplicate callback and zero supplier earnings.",
  );
  const route = "/admin/partner-imports/" + connection._id;
  row.variants[0].stock = 12;
  const pricePath = "/admin/partner-imports/pricing";
  const input = {
    source: connection.id,
    rule: {
      priceMode: "percentage",
      markup: 15,
      pricingBasis: "supplierCost",
      syncPrice: true,
    },
  };
  assert.equal(
    (await api(pricePath + "/preview", input, f.customer)).status,
    403,
  );
  const plan = await api(pricePath + "/preview", input);
  assert.equal(plan.status, 200, JSON.stringify(plan.data).slice(0, 400));
  assert.equal(plan.data.totals.products, 30);
  assert.equal(plan.data.totals.protected, 0);
  const changeBody = { ...input, token: plan.data.token };
  assert.equal((await api(pricePath + "/apply", changeBody)).status, 400);
  changeBody.confirm = true;
  assert.equal(
    (await api(pricePath + "/apply", { ...changeBody, token: "bad" })).status,
    400,
  );
  const change = await api(pricePath + "/apply", changeBody);
  assert.equal(change.status, 200, JSON.stringify(change.data));
  assert.equal((await api(pricePath + "/apply", changeBody)).status, 400);
  const staleEdit = await api(
    route,
    { revision: connection.configurationRevision, markup: 20 },
    f.admin,
    "PATCH",
  );
  assert.equal(staleEdit.status, 409);
  await tick(sourceReader);
  assert.equal(
    (await f.Product.findById(product._id)).variantPrices[0].customerUnitAmount,
    57500,
  );
  const restore = { source: connection.id, action: "restore" };
  const restorePlan = await api(pricePath + "/preview", restore);
  assert.equal(restorePlan.data.rules[0].after.priceMode, "smart99");
  assert.equal(
    (
      await api(pricePath + "/apply", {
        ...restore,
        confirm: true,
        token: restorePlan.data.token,
      })
    ).status,
    200,
  );
  await tick(sourceReader);
  assert.equal((await f.Product.findById(product._id)).price, 599);
  assert.equal((await f.Order.findById(cancelled._id)).items[0].price, 599);
  console.log(
    "PASS price preview is read-only, 599 checkout, confirmed change to percentage, stale rejection, restore and historical order preservation.",
  );
  const editedListing = await M.Listing.findOne({ product: product._id });
  assert.ok(editedListing);
  const updated = await M.Audit.findOne({
    listing: editedListing._id,
    connection: connection._id,
    type: "updated",
  }).sort({ _id: -1 });
  assert.ok(updated);
  const pause = await api(route + "/action", { action: "pause" });
  assert.equal(pause.status, 200);
  const laterName = "Edited by administrator";
  await f.Product.updateOne(
    { _id: product._id },
    { $set: { name: laterName } },
  );
  assert.equal((await api(route + "/rollback/" + updated._id, {})).status, 400);
  assert.equal(
    (await api(route + "/action", { action: "resume" })).status,
    200,
  );
  await tick(sourceReader);
  assert.equal((await f.Product.findById(product._id)).name, laterName);
  assert.equal((await api(route + "/report?period=weekly")).status, 200);
  console.log(
    "PASS brand markup recalculation, stale settings rejection, pause/resume, protection of later manual edits during rollback and sync, weekly report.",
  );
  console.log(
    "PASS mobile admin URL-only import, background publication after closing browser, refresh, admin authorization, full and COD-advance payments, exact paise, duplicate callbacks, supplier entitlements, stock and unavailable checkout. Synthetic gateway and partner; real Express and Mongo transactions.",
  );
} finally {
  if (browser) await browser.close();
  await f.close();
}
