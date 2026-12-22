import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mockStorefront, startStorefrontFixture } from "./storefront-fixture.mjs";

process.env.VITE_API_URL = "http://127.0.0.1:4482/api";
const fixture = await startStorefrontFixture(4482);
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.GYMDROBE_CHROMIUM_PATH });
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  const source = fixture.products[0];
  const product = {
    ...source, colors:["Black"], sizes:["S","M","L"], name:"Training tank",
    catalogueOnly:true, purchasable:false, stock:0, variants:{}, price:null,
    previewStatus:{
      options:[
        {color:"Black",size:"S",retailPaise:59900,state:"sold"},
        {color:"Black",size:"M",retailPaise:59900,state:"available"},
        {color:"Black",size:"L",retailPaise:79900,state:"unknown"},
      ],
      expires:Date.now()+100000, retailUntil:Date.now()+25000,
    }
  };
  const {requests} = await mockStorefront(context, [product]);
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", e=>console.error(e.message));
  await page.goto(fixture.url + "/product/" + product.id);
  const panel = page.locator(".gd-verification");
  await panel.waitFor();
  assert.match(await panel.innerText(), /From ₹599/i);
  assert.match(await panel.locator("li").first().innerText(), /Out of stock/i);
  assert.match(await panel.innerText(), /Ordering is paused on GymDrobe/i);
  assert.match(await panel.locator("li[data-state=reported]").innerText(), /In stock at brand/i);
  assert.match(await panel.locator("li[data-state=unknown]").innerText(), /Unconfirmed/i);
  assert.equal(await page.locator(".product-primary-actions").count(), 0);
  assert.equal(await panel.locator("a").getAttribute("href"), "/shop?availability=in-stock");
  const recheck = panel.getByRole("button",{name:"Check availability again"});
  const reads = () => requests.filter(r => r.path === "/api/products/" + product.id).length;
  const before = reads();
  await recheck.click();
  await panel.getByText("Ordering is still unavailable for this item.").waitFor();
  assert.ok(reads() > before);
  assert.ok(await recheck.isDisabled());
  assert.equal(await page.locator(".product-primary-actions").count(), 0);
  assert.equal(await page.locator(".main-photo img").first().evaluate(el => getComputedStyle(el).objectFit), "contain");
  await panel.scrollIntoViewIfNeeded();
  if (process.env.PDP_EVIDENCE) await page.screenshot({path:process.env.PDP_EVIDENCE+"/pdp-preview.png"});

  // The same open page should pick up an approved offer on its next read.
  delete product.previewStatus;
  Object.assign(product, {
    catalogueOnly:false, purchasable:true, price:599, discount:0, stock:3,
    variants:{Black:{S:0,M:2,L:1}},
    variantPrices:["S","M","L"].map(size=>({color:"Black",size,customerUnitAmount:size==="L"?79900:59900})),
  });
  await page.locator(".product-primary-actions").waitFor();
  assert.ok(requests.filter(r=>r.path==="/api/products/"+product.id).length >= 2);
  const size = name=>page.getByRole("button",{name:new RegExp("^Size "+name+"(,|$)")});
  assert.ok(await size("S").isDisabled());
  assert.match(await page.locator(".detail-price").innerText(), /From ₹599/i);
  await size("L").click();
  assert.match(await page.locator(".detail-price").innerText(), /₹799/);
  // Reconnecting keeps the chosen size even when several resume events coincide.
  const previousReads = reads();
  const resumed = page.waitForResponse(response => new URL(response.url()).pathname === "/api/products/"+product.id);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await resumed;
  assert.equal(reads(), previousReads + 1);
  assert.match(await page.locator(".detail-price").innerText(), /₹799/);
  await page.locator("#product-reviews").scrollIntoViewIfNeeded();
  const actions = page.locator(".product-primary-actions.is-floating");
  await actions.waitFor();
  const nav = await page.locator(".shopping-bottom-nav").boundingBox();
  const bar = await actions.boundingBox();
  assert.ok(bar.y + bar.height <= nav.y + 1);
  if (process.env.PDP_EVIDENCE) await page.screenshot({path:process.env.PDP_EVIDENCE+"/pdp-sticky.png"});
  await actions.getByRole("button",{name:/Add to Bag/i}).click();
  await page.getByText("✓ Added to your bag").waitFor();
  assert.equal(await actions.getByRole("link", {name:"View Bag",exact:true}).getAttribute("href"), "/cart");
  assert.equal(await actions.getByRole("button", {name:/Add to Bag/i}).count(), 0);
  await page.getByRole("button",{name:"Buy Now",exact:true}).click();
  await page.waitForURL("**/checkout?mode=buy-now");
  await page.goto(fixture.url + "/shop?size=L");
  const available = page.getByRole("button", {name:"Available to buy",exact:true});
  await available.click();
  await page.waitForURL("**/shop?size=L&availability=in-stock");
  await page.getByRole("button", {name:"Available to buy", pressed:true}).waitFor();
  const tools = page.locator(".shop-page .shop-toolbar");
  const footer = await tools.boundingBox();
  const shoppingNav = await page.locator(".shopping-bottom-nav").boundingBox();
  assert.ok(footer && shoppingNav && Math.abs(footer.y + footer.height - shoppingNav.y) <= 2);
  await tools.getByRole("button", { name: /Filters/ }).click();
  const drawer = page.getByRole("dialog");
  await drawer.waitFor();
  const sheet = await drawer.boundingBox();
  assert.ok(sheet && Math.abs(sheet.y + sheet.height - page.viewportSize().height) <= 2);
  await drawer.getByRole("button", { name: "Close dialog" }).click();
  const card = page.locator(".shop-results .gm-product-card").first();
  await card.waitFor();
  assert.match(await card.locator(".gm-product-price").innerText(), /₹799/);
  assert.equal(new URL(await card.locator(".gm-product-image").getAttribute("href"),fixture.url).searchParams.get("size"),"L");
  if (process.env.PDP_EVIDENCE) await page.screenshot({path:process.env.PDP_EVIDENCE+"/shop-available.png"});
  await card.getByRole("button", {name:/Quick add/}).click();
  const quick = page.getByRole("dialog");
  await quick.getByRole("button", {name:/Buy Now/i}).waitFor();
  assert.match(await quick.locator(".detail-price").innerText(), /₹799/);
  await quick.getByRole("button", {name:/Buy Now/i}).click();
  await page.waitForURL("**/checkout?mode=buy-now");
  console.log("Passed mobile restricted preview, explicit and automatic refresh, reconnect, filtered Quick add, size selection, sticky bar, Add to Bag and Buy Now.");
} finally {
  await browser?.close();
  await fixture.server.close();
}
