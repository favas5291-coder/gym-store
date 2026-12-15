// Same isolated Mongo replica and local browser setup as manual-fulfilment-browser.mjs.
import { createRequire } from "node:module";
import { once } from "node:events";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { startMarketplaceFixture } from "./marketplace-fixture.mjs";

const base = path.resolve(
  process.env.GYMDROBE_MARKETPLACE_BACKEND_DIR || "../partner-api",
);
process.env.GYMDROBE_MARKETPLACE_BACKEND_DIR = base;
const req = createRequire(path.join(base, "package.json"));
const f = await startMarketplaceFixture({ port: 19459 });
const express = req("express");
const support = express();
support.use(express.json());
support.use("/api/support", req("./routes/supportRoutes"));
const server = support.listen(0, "127.0.0.1");
await once(server, "listening");
let browser;
try {
  const order = {
    orderNumber: "GD-DEMO-123",
    createdAt: new Date(),
    user: f.customer._id,
    status: "shipped",
    items: [
      { product: f.customer._id, name: "Test shirt", price: 799, quantity: 1 },
    ],
    payment: {
      method: "razorpay",
      status: "paid",
      amountPaid: 799,
      amountDue: 0,
    },
    pricing: { finalTotal: 799 },
    directShipments: [
      {
        key: "delivery-0",
        itemIndices: [0],
        status: "in-transit",
        carrier: "Demo courier",
        trackingNumber: "TEST-123",
        updatedAt: new Date(),
      },
    ],
  };
  await f.Order.collection.insertOne(order);
  const engine =
    process.env.GYMDROBE_PARTNER_BROWSER === "webkit" ? webkit : chromium;
  browser = await engine.launch({
    executablePath:
      engine === webkit
        ? process.env.GYMDROBE_WEBKIT_PATH
        : process.env.GYMDROBE_CHROMIUM_PATH,
  });
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 390, height: 844 },
  });
  await context.addInitScript(
    (token) => localStorage.setItem("gymdrobe-auth-token", token),
    f.token(f.customer),
  );
  await context.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== f.url) return route.abort();
    if (u.pathname.startsWith("/api/support")) {
      const response = await route.fetch({
        url:
          "http://127.0.0.1:" + server.address().port + u.pathname + u.search,
      });
      return route.fulfill({ response });
    }
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(12000);
  await page.goto(f.url + "/orders/" + order.orderNumber + "/track", {
    waitUntil: "domcontentloaded",
  });
  const panel = page.getByLabel("Shipment details");
  await panel.getByText(/In transit/).waitFor();
  await panel.getByText(/TEST-123/).waitFor();
  if (process.env.GYMDROBE_SUPPORT_EVIDENCE)
    await page.screenshot({
      path: path.join(
        process.env.GYMDROBE_SUPPORT_EVIDENCE,
        "shipment-" + engine.name() + ".png",
      ),
    });
  await page.goto(f.url + "/help?order=" + order.orderNumber, {
    waitUntil: "domcontentloaded",
  });
  // Localised self-service does not send anything until the customer submits.
  const help = page.locator(".gd-help");
  await help.getByRole("button", { name: "हिन्दी" }).click();
  await help.locator("#help-search").fill("रिफ़ंड");
  const refund = help.locator("details").filter({ hasText: "मेरे रिफ़ंड" });
  await refund.locator("summary").click();
  await refund.locator("button").click();
  assert.equal(await help.locator("#help-topic").inputValue(), "Payment question");
  assert.equal(await help.locator("#help-order").inputValue(), order.orderNumber);
  assert.match(await help.locator("#help-subject").inputValue(), /रिफ़ंड/);
  await help.getByRole("button", { name: "മലയാളം" }).click();
  await help.getByRole("heading", { name: "എങ്ങനെ സഹായിക്കാം?" }).waitFor();
  assert.equal(await help.locator("#help-search").inputValue(), "");
  await help.locator("details").first().locator("summary").click();
  await help.locator("details").first().locator("button").click();
  assert.equal(await help.locator("#help-topic").inputValue(), "Delivery");
  assert.match(await help.locator("#help-subject").inputValue(), /എവിടെയാണ്/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await help.getByRole("button", { name: "English" }).click();
  await page.locator("#help-subject").fill("Shipping");
  await page.locator("#help-message").fill("Where is my order?");
  await page
    .locator("#help-message")
    .locator("xpath=ancestor::form")
    .locator('button[type="submit"]')
    .click();
  await page
    .getByText(/Shipment updates include in transit/i)
    .first()
    .waitFor();
  if (process.env.GYMDROBE_SUPPORT_EVIDENCE)
    await page.screenshot({
      path: path.join(
        process.env.GYMDROBE_SUPPORT_EVIDENCE,
        "support-" + engine.name() + ".png",
      ),
    });
  // The final UI refresh can still be in route.fetch when the assertion
  // resolves. Drain routed requests before the browser tears down cookies.
  await context.unrouteAll({ behavior: "wait" });
  assert.deepEqual(errors, []);
  console.log(
    "PASS mobile customer tracking and automatic scoped support on " +
      engine.name(),
  );
} finally {
  if (browser) await browser.close();
  server.close();
  await f.close();
}
