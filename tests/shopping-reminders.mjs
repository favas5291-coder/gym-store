// Runs only with the existing disposable loopback replica and synthetic provider boundary.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { startMarketplaceFixture } from "./marketplace-fixture.mjs";
const root = path.resolve(process.env.GYMDROBE_MARKETPLACE_BACKEND_DIR),
  require = createRequire(path.join(root, "package.json"));
Object.assign(process.env, {
  REMINDER_QA: "1",
  REMINDER_SECRET: crypto.randomBytes(32).toString("hex"),
  REMINDER_LIVE_ALLOWED: "true",
  REMINDER_TEST_CONTACTS: "person@gmail.com,+919876543210",
  REMINDER_WA_PHONE_ID: "test-phone-id",
  REMINDER_WA_APP_SECRET: crypto.randomBytes(32).toString("hex"),
});
const f = await startMarketplaceFixture(),
  S = require("./utils/reminders/service"),
  M = S.M,
  mongo = require("mongoose"),
  oid = () => new mongo.Types.ObjectId();
const sends = [];
S.provider.status = async () => ({
  ready: true,
  sender: "Controlled test sender",
});
S.provider.send = async (msg) => {
  sends.push(msg);
  return "fixture-" + msg.id;
};
const id = String(oid()),
  owner = "u:" + f.customer._id,
  view = { id, size: "M", colour: "Black", quantity: 1 };
const base = new Date();
base.setUTCHours(15, 0, 0, 0);
if (base < new Date()) base.setUTCDate(base.getUTCDate() + 1);
const at = (min) => new Date(+base + min * 60000);
const settings = () =>
  M.Config.updateOne(
    { _id: "store" },
    {
      $set: {
        dryRun: false,
        paused: false,
        emailConfiguration: S.provider.fingerprint("email"),
        waConfiguration: S.provider.fingerprint("whatsapp"),
        testedEmail: base,
        testedWhatsApp: base,
        delay: 60,
      },
    },
    { upsert: true },
  );
async function clear() {
  for (const model of Object.values(M)) await model.deleteMany({});
  await f.Order.deleteMany({});
  await settings();
  sends.length = 0;
}
async function enroll(
  who = owner,
  scope = "future",
  channel = "whatsapp",
  cart = [],
) {
  const b = {
    scope,
    channel,
    cart,
    contact: channel === "email" ? "person@gmail.com" : "+919876543210",
    view,
  };
  const { id } = await S.challenge(who, b, base);
  assert.equal(sends.at(-1).kind, "verification");
  await assert.rejects(S.verify(who, { id, code: "000000" }, base), /Invalid/);
  await S.verify(who, { id, code: sends.at(-1).code }, base);
}
const event = (kind, body) => ({ kind, event: crypto.randomUUID(), ...body });
let browser;
try {
  await Promise.all(Object.values(M).map((m) => m.createIndexes()));
  await f.Product.collection.insertOne({
    _id: new mongo.Types.ObjectId(id),
    name: "Compression T-shirt",
    brand: "GymDrobe",
    sku: "REMINDER-TEST",
    slug: "reminder-compression",
    category: "T-shirts",
    isActive: true,
    price: 599,
    stock: 5,
    sizes: ["M"],
    colors: ["Black"],
    variants: { Black: { M: 5 } },
    images: ["https://www.gymdrobe.com/favicon.svg"],
  });
  await clear();
  await S.activity("g:" + oid(), event("view", { view }), base);
  assert.equal(await M.Preference.countDocuments(), 0);
  await enroll();
  const e = event("cart", { cart: [view] });
  await S.activity(owner, e, at(30));
  await S.activity(owner, e, at(41));
  assert.equal(+(await M.Preference.findById(owner)).due, +at(90));
  assert.equal(await S.dispatch(at(89)), false);
  // New module instance resembles process restart; all scheduling data stays in Mongo.
  delete require.cache[require.resolve("./utils/reminders/service")];
  const restarted = require("./utils/reminders/service");
  await Promise.all([restarted.dispatch(at(90)), S.dispatch(at(90))]);
  assert.equal(sends.filter((x) => x.kind === "cart").length, 1);
  const cartURL = sends.at(-1).url;
  await assert.rejects(
    S.redeem(new URL(cartURL).hash.slice(1), false, at(1531)),
    /expired/,
  );
  await S.activity(owner, event("view", { view }), at(100));
  await S.dispatch(at(160));
  assert.equal(sends.length, 2);
  assert.equal(
    (await M.Receipt.findOne({ status: "suppressed" })).reason,
    "24-hour limit",
  );
  console.log(
    "PASS 15:00 product → 15:30 cart → 16:30 one WhatsApp cart reminder; restart, concurrent workers, duplicated event, returning preference and rolling cap.",
  );
  browser = await chromium.launch({
    executablePath: process.env.GYMDROBE_CHROMIUM_PATH || undefined,
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (x) => console.error("Browser error", x.message));
  await page.goto(f.url + new URL(cartURL).pathname + new URL(cartURL).hash);
  await page
    .getByRole("button", { name: "Restore and open cart" })
    .click({ timeout: 18000 });
  await page.waitForURL("**/cart");
  await page
    .getByText("Compression T-shirt", { exact: true })
    .first()
    .waitFor();
  console.log(
    "PASS expiring guest-safe mobile cart link restored the product through normal bag repricing without account credentials.",
  );
  await clear();
  await enroll(owner, "product", "email");
  await S.dispatch(at(60));
  const email = sends.at(-1);
  assert.equal(email.kind, "product");
  assert.match(email.url, /size=M&colour=Black/);
  await page.goto(
    f.url + new URL(email.url).pathname + new URL(email.url).search,
  );
  await page
    .getByRole("heading", { name: "Compression T-shirt", exact: true })
    .first()
    .waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Remind me in 1 hour" }).count(),
    1,
  );
  await page.getByRole("button", { name: "Remind me in 1 hour" }).click();
  await page.getByLabel("Channel", { exact: true }).selectOption("email");
  await page.getByLabel("Email address").fill("person@gmail.com");
  await M.Cap.deleteMany({});
  await page.getByRole("button", { name: "Send verification code" }).click();
  await page.getByLabel("Verification code").waitFor();
  // Exercise a real pause between receiving a challenge and entering
  // its code. Initial guest access must not unmount the product form.
  await page.waitForTimeout(500);
  await page.getByLabel("Verification code").fill(sends.at(-1).code);
  await page.getByRole("button", { name: "Verify and enable" }).click();
  await page.getByText("Your reminder is enabled.").waitFor();
  await S.redeem(new URL(email.unsubscribe).hash.slice(1), true, at(62));
  assert.equal(
    await M.Preference.countDocuments({ enabled: true, channel: "email" }),
    0,
  );
  console.log(
    "PASS mobile product link preserved variant; new guest enabled a one-time email reminder to a Gmail address through the simulated provider; unsubscribe stopped the channel.",
  );
  for (const method of ["cod", "cod-partial", "razorpay"]) {
    await clear();
    await enroll();
    await S.activity(owner, event("cart", { cart: [view] }), at(30));
    await f.Order.collection.insertOne({
      user: f.customer._id,
      status: "confirmed",
      paymentMethod: method,
      createdAt: at(85),
      items: [{ product: new mongo.Types.ObjectId(id) }],
    });
    await S.dispatch(at(90));
    assert.equal(sends.length, 1);
    assert.ok(await M.Receipt.exists({ reason: "Order placed" }));
  }
  await clear();
  await enroll();
  await S.activity(owner, event("cart", { cart: [view] }), at(30));
  await S.activity(owner, event("cart", { cart: [], removed: [view] }), at(40));
  await S.dispatch(at(100));
  assert.equal(sends.length, 1);
  await clear();
  await enroll();
  await f.Product.updateOne(
    { _id: id },
    { $set: { "variants.Black.M": 0, stock: 0 } },
  );
  await S.dispatch(at(60));
  assert.equal(sends.length, 1);
  await f.Product.updateOne(
    { _id: id },
    { $set: { "variants.Black.M": 5, stock: 5 } },
  );
  await clear();
  await enroll();
  const body = JSON.stringify({
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: "test-phone-id" },
              messages: [
                {
                  from: "919876543210",
                  id: "mock-stop",
                  text: { body: "STOP" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const hook = await fetch(f.apiURL + "/reminder-events", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Hub-Signature-256":
        "sha256=" +
        crypto
          .createHmac("sha256", process.env.REMINDER_WA_APP_SECRET)
          .update(body)
          .digest("hex"),
    },
    body,
  });
  assert.equal(hook.status, 200);
  await S.dispatch(at(60));
  assert.equal(sends.length, 1);
  await clear();
  await enroll();
  let attempts = 0;
  await S.dispatch(at(60), {
    status: S.provider.status,
    send: async () => {
      attempts++;
      throw Error("Timeout");
    },
  });
  await S.dispatch(at(61));
  assert.equal(attempts, 1);
  assert.ok(await M.Receipt.exists({ status: "unknown" }));
  console.log(
    "PASS COD/advance and prepaid qualifying orders cancelled; empty cart, removed variant, sold-out stock and signed WhatsApp STOP suppressed; ambiguous provider timeout never retried.",
  );
  await clear();
  await enroll(owner, "future", "email");
  await M.Cap.deleteMany({});
  await enroll(owner, "product", "whatsapp");
  await S.dispatch(at(60));
  await S.activity(owner, event("view", { view }), at(90));
  assert.equal((await M.Preference.findById(owner)).channel, "email");
  await S.dispatch(at(150));
  assert.equal(sends.filter((x) => x.kind !== "verification").length, 1);
  await S.activity(owner, event("view", { view }), at(1510));
  await S.dispatch(at(1570));
  assert.equal(sends.at(-1).channel, "email");
  console.log(
    "PASS a one-time WhatsApp request preserved the existing email preference, and the rolling cap held across both channels.",
  );
  const post = async (route, b, actor = f.admin) => {
    const response = await fetch(f.apiURL + route, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + f.token(actor),
      },
      body: JSON.stringify(b),
    });
    return { status: response.status, data: await response.json() };
  };
  await clear();
  await enroll();
  const placedAt = new Date(),
    started = new Date(+placedAt - 55 * 60000);
  await M.Preference.updateOne(
    { _id: owner },
    {
      $set: {
        started,
        lastAction: started,
        due: new Date(+placedAt + 5 * 60000),
      },
    },
  );
  const token = crypto.randomUUID(),
    checkoutBody = {
      checkoutToken: token,
      paymentMethod: "cod-partial",
      deliveryMethod: "standard",
      shippingAddress: f.fixtures.shippingAddress,
      items: [{ id, quantity: 1, selectedSize: "M", selectedColor: "Black" }],
    };
  const start = await post(
    "/payments/razorpay/order",
    checkoutBody,
    f.customer,
  );
  assert.equal(start.status, 200, JSON.stringify(start.data));
  const proof = await post(
    "/payments/razorpay/verify",
    { ...f.gateway.capture(start.data.razorpayOrderId), checkoutToken: token },
    f.customer,
  );
  assert.equal(proof.status, 200, JSON.stringify(proof.data));
  const actualOrder = await f.Order.findOne({ checkoutToken: token });
  assert.ok(
    actualOrder.payment.amountPaid > 0 && actualOrder.payment.amountDue > 0,
  );
  await S.orderPlaced(actualOrder, placedAt);
  assert.equal((await M.Preference.findById(owner)).status, "cancelled");
  assert.equal(await S.dispatch(new Date(+placedAt + 5 * 60000)), false);
  console.log(
    "PASS real COD-advance HTTP checkout with a synthetic captured payment cancelled the pending reminder before its due time.",
  );
  assert.equal(
    (
      await post("/reminders/admin/test", {
        channel: "email",
        contact: "other@example.test",
      })
    ).status,
    403,
  );
  const adminTest = await post("/reminders/admin/test", {
    channel: "email",
    contact: "person@gmail.com",
  });
  assert.equal(adminTest.status, 200, JSON.stringify(adminTest.data));
  assert.equal(
    (
      await post("/reminders/admin/confirm-test", {
        id: adminTest.data.id,
        received: true,
      })
    ).status,
    400,
  );
  await S.redeem(new URL(sends.at(-1).unsubscribe).hash.slice(1), true);
  assert.equal(
    (
      await post("/reminders/admin/confirm-test", {
        id: adminTest.data.id,
        received: true,
      })
    ).status,
    200,
  );
  console.log(
    "PASS designated test allowlist and activation gate require actual opt-out evidence after test handoff.",
  );
  await page.addInitScript(
    (t) => localStorage.setItem("gymdrobe-auth-token", t),
    f.token(f.admin),
  );
  await page.goto(f.url + "/admin/shopping-reminders");
  await page.getByRole("heading", { name: "Delivery controls" }).waitFor();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByRole("button", { name: "Resume", exact: true }).waitFor();
  await fs.mkdir("test-results/reminders", { recursive: true });
  await page.screenshot({
    path: "test-results/reminders/admin-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.screenshot({
    path: "test-results/reminders/admin-desktop.png",
    fullPage: true,
  });
  assert.equal((await fetch(f.apiURL + "/reminders/admin")).status, 401);
  console.log(
    "PASS mobile and desktop admin controls, durable pause, admin authorization. Provider simulated; no external message sent.",
  );
} finally {
  await browser?.close();
  await f.close();
}
