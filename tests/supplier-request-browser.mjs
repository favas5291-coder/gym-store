import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import crypto from "node:crypto";
import { chromium, webkit } from "playwright";
import { startMarketplaceFixture } from "./marketplace-fixture.mjs";

const backend = path.resolve(
  process.env.GYMDROBE_MARKETPLACE_BACKEND_DIR || "../partner-api",
);
const require = createRequire(path.join(backend, "package.json"));
process.env.PARTNER_IMPORT_ENABLED = "true";
process.env.VITE_GA_MEASUREMENT_ID = "G-TEST1234";
process.env.PARTNER_IMPORT_KEY = crypto.randomBytes(32).toString("hex");
const f = await startMarketplaceFixture({ port: 4163 });
let browser;
try {
  const mongoose = require("mongoose");
  const { Connection, Listing } = require("./models/PartnerImport");
  const Request = require("./models/SupplierPriceRequest");
  await Request.createIndexes();
  const supplier = new mongoose.Types.ObjectId();
  await require("./models/Supplier").collection.insertOne({
    _id: supplier,
    name: "Controlled",
    status: "active",
    verification: { status: "verified" },
    fulfillment: { dispatchToCustomer: true },
  });
  const origin = "https://brand.example.com";
  const source = await Connection.create({
    supplier,
    origin,
    currency: "INR",
    repairEnabled: true,
    name: "Controlled",
    platform: "shopify",
    dispatchConfirmed: true,
    statusSales: true,
    priceMode: "smart99",
    autoPublish: true,
  });
  const row = {
    id: "item",
    name: "Gym tee",
    brand: "Controlled",
    category: "T-shirts",
    url: origin + "/products/item",
    images: [origin + "/item.webp"],
    currency: "INR",
    sourcePrice: 500,
    supplierCost: 350,
    stock: 1,
    inventoryUrl: "/products/item.json",
    variants: [
      { id: "black", size: "M", color: "Black", sku: "tee-m", stock: 1 },
      {
        id: "red",
        size: "M",
        color: "Red",
        sku: "tee-red",
        mrp: 899,
        stock: 1,
      },
    ],
  };
  await Listing.create({
    connection: source._id,
    externalId: row.id,
    source: row,
    problem: "Supply verified MRP",
  });
  const adminPath = "/admin/partner-imports/supplier-request/" + source.id;
  const call = (endpoint, payload, user, method = "POST") =>
    fetch(f.apiURL + endpoint, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(user ? { Authorization: "Bearer " + f.token(user) } : {}),
      },
      body: JSON.stringify(payload),
    });
  assert.equal((await call(adminPath, {}, f.customer)).status, 403);
  const useWebKit = process.env.GYMDROBE_PARTNER_BROWSER === "webkit";
  browser = await (useWebKit ? webkit : chromium).launch({
    executablePath: useWebKit
      ? process.env.GYMDROBE_WEBKIT_PATH
      : process.env.GYMDROBE_CHROMIUM_PATH,
  });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(10000);
  await page.route("https://**", (route) => route.abort());
  const allowAnalytics = () =>
    localStorage.setItem("gymdrobe-analytics-consent-v1", "granted");
  await page.addInitScript(allowAnalytics);
  await page.addInitScript(
    (token) => localStorage.setItem("gymdrobe-auth-token", token),
    f.token(f.admin),
  );
  await page.goto(f.url + "/admin/automatic-brand-importer", {
    waitUntil: "domcontentloaded",
  });
  const section = page.locator("#supplier-request");
  const advanced = page.locator("#brand-advanced");
  const action = (name) =>
    page.locator("#publish-action").getByRole("button", { name });
  await action(/Publish All Products/i).waitFor();
  assert.equal(await advanced.evaluate((el) => el.open), false);
  assert.equal(await Request.countDocuments(), 0);
  await advanced.locator("summary").first().click();
  await section.locator("summary").first().click();
  await section.getByRole("button",{name:"Create private request"}).click();
  await action(/Publish All Products/i).waitFor();
  assert.equal(await advanced.evaluate((el) => el.open), true);
  assert.equal(await section.evaluate((el) => el.open), true);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  const draft = section.locator("textarea").first();
  await page.waitForFunction(() =>
    document
      .querySelector("#supplier-request textarea")
      ?.value.includes("/supplier/price-request#"),
  );
  const link = (await draft.inputValue()).match(/http[^\s]+/)[0];
  const token = new URL(link).hash.slice(1);
  assert.equal(
    await page
      .locator("#gymdrobe-google-analytics, a[href*=price-request]")
      .count(),
    0,
  );
  assert.equal(
    (await Request.collection.findOne({ _id: source._id })).digest,
    crypto.createHash("sha256").update(token).digest("hex"),
  );
  const proposed = {
    token,
    confirm: true,
    name: "Fixture supplier",
    mrps: "v_red,1000",
  };
  assert.equal((await call("/supplier-prices/submit", proposed)).status, 400);
  const view = await (await call("/supplier-prices/open", { token })).json();
  assert.equal(view.rows[0].variants.length, 1);
  assert.doesNotMatch(
    JSON.stringify(view),
    /supplierCost|sourcePrice|inventoryUrl|tee-red|credential/,
  );
  const guest = await browser.newPage({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  guest.setDefaultTimeout(10000);
  await guest.route("https://**", (r) => r.abort());
  await guest.addInitScript(allowAnalytics);
  const leaks = [];
  guest.on("request", (r) => {
    if (
      r.url().includes(token) ||
      r.headers().referer?.includes(token) ||
      (!r.url().includes("/api/supplier-prices/") &&
        r.postData()?.includes(token))
    )
      leaks.push(r.resourceType());
  });
  await guest.goto(link, { waitUntil: "domcontentloaded" });
  await guest.getByLabel(/Black M/).fill("899");
  assert.equal(new URL(guest.url()).hash, "");
  assert.ok(
    await guest.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await guest.getByLabel("Your name").fill(proposed.name);
  await guest.getByRole("checkbox").check();
  if (process.env.GYMDROBE_REQUEST_SHOT)
    await guest.screenshot({
      path: process.env.GYMDROBE_REQUEST_SHOT,
      fullPage: true,
    });
  await guest.getByRole("button", { name: /Submit 1/ }).click();
  await guest.getByText(/Thank you/).waitFor();
  assert.deepEqual(leaks, []);
  assert.equal(await guest.locator("#gymdrobe-google-analytics").count(), 0);
  assert.equal(
    (
      await call("/supplier-prices/submit", {
        ...proposed,
        mrps: "v_black,999",
      })
    ).status,
    410,
  );
  assert.equal((await call("/supplier-prices/open", { token })).status, 410);
  assert.equal((await Connection.findById(source.id)).verifiedMrps, undefined);
  // Optional replies stay in Advanced Settings, even on a fresh tab.
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await section.getByText("Review supplier prices", {exact:true}).waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await action(/Publish All Products/i).waitFor();
  await advanced.locator("summary").first().click();
  await section.getByText("Review supplier prices", {exact:true}).click();
  await section
    .getByRole("button", { name: /Confirm 1 supplier price/i })
    .waitFor();
  if (process.env.GYMDROBE_REQUEST_REVIEW_SHOT) {
    await page.setViewportSize({ width: 1280, height: 870 });
    await section.screenshot({
      path: process.env.GYMDROBE_REQUEST_REVIEW_SHOT,
    });
  }
  const refreshed = page.waitForResponse(
    (response) =>
      response.url().includes("/repair/preview") &&
      response.request().postData()?.includes("v_black,899"),
  );
  await section
    .getByRole("button", { name: /Confirm 1 supplier price/i })
    .click();
  const preview = await (await refreshed).json();
  assert.equal(preview.mrp.missing, 0);
  assert.equal(preview.rows[0].price, 599);
  assert.equal(preview.candidates, 1);
  await action(/Publish All Products/i).waitFor();
  assert.equal(await advanced.evaluate((el) => el.open), false);
  await page.waitForFunction(() =>
    Object.keys(sessionStorage).some((k) =>
      sessionStorage.getItem(k)?.includes("v_black,899"),
    ),
  );
  assert.equal((await Connection.findById(source.id)).verifiedMrps, undefined);
  const saved = await (await call(adminPath, undefined, f.admin, "GET")).json();
  assert.equal(
    (
      await call(
        adminPath,
        { requestId: saved.request.requestId, closeReply: true },
        f.admin,
        "DELETE",
      )
    ).status,
    200,
  );
  const second = await (await call(adminPath, {}, f.admin)).json();
  assert.ok(second.token);
  assert.equal(
    (await call(adminPath, { requestId: second.requestId }, f.admin, "DELETE"))
      .status,
    200,
  );
  assert.equal(
    (await call("/supplier-prices/open", { token: second.token })).status,
    410,
  );
  const third = await (await call(adminPath, {}, f.admin)).json();
  assert.ok(third.token);
  await Request.updateOne(
    { _id: source._id },
    { $set: { expires: new Date(1) } },
  );
  assert.equal(
    (await call("/supplier-prices/open", { token: third.token })).status,
    410,
  );
  const fourth = await (await call(adminPath, {}, f.admin)).json();
  assert.ok(fourth.token);
  const submissions = await Promise.all(
    ["700", "900"].map((price) =>
      call("/supplier-prices/submit", {
        ...proposed,
        token: fourth.token,
        mrps: "v_black," + price,
      }),
    ),
  );
  assert.deepEqual(submissions.map((r) => r.status).sort(), [200, 410]);
  console.log(
    "PASS one-click private request, scope, expiry, revocation, automatic reply detection on return and reload, atomic submission, preview and next publish action.",
  );
} finally {
  await browser?.close();
  await f.close();
}
