import assert from "node:assert/strict";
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
      stock: 12,
      supplierCost: 500,
      taxRateBps: 0,
    },
  ],
};
const sourceReader = async (_source, url) => {
  const testUrl = new URL(url, origin);
  assert.equal(testUrl.origin, origin);
  if (testUrl.pathname === "/")
    return {
      buffer: Buffer.from(
        '<link rel="product-feed" href="/partner-catalogue">',
      ),
      type: "text/html",
      url: origin,
    };
  const result = testUrl.pathname.startsWith("/inventory/")
    ? row
    : { products: [row] };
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
  await page.goto(f.url + "/admin/automatic-brand-importer");
  await page
    .getByRole("heading", { name: "Automatic Brand Importer" })
    .waitFor();
  await page.getByLabel("Official brand website").fill(origin);
  await page
    .getByRole("button", { name: "Import all products", exact: true })
    .first()
    .click();
  await page.getByRole("combobox", { name: "Connected brand" }).waitFor();
  await page.close();
  await tick(sourceReader);
  const j = await M.Job.findOne();
  assert.equal(j.published, 1, JSON.stringify(j.issues));
  const product = await f.Product.findOne({ name: row.name });
  assert.equal(product.variantPrices[0].customerUnitAmount, 109890);
  const reopened = await ctx.newPage();
  await reopened.goto(f.url + "/admin/automatic-brand-importer");
  await reopened.getByText(/1 published/).waitFor();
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
      assert.equal(order.items[0].price, 1098.9);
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
  const change = await api(
    route,
    { revision: connection.configurationRevision, markup: 15 },
    f.admin,
    "PATCH",
  );
  assert.equal(change.status, 200, JSON.stringify(change.data));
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
    114885,
  );
  const updated = await M.Audit.findOne({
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
