import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mockStorefront, startStorefrontFixture } from "./storefront-fixture.mjs";

process.env.VITE_API_URL = "http://127.0.0.1:4476/api";
const fixture = await startStorefrontFixture(4476);
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.GYMDROBE_CHROMIUM_PATH });
  const context = await browser.newContext({ viewport: { width:390, height:844 }, hasTouch:true, isMobile:true });
  const product = {
    ...fixture.products[0], name:"Test trackpants", price:null,
    sizes:["S","L"], colors:["Black"], stock:0, variants:{},
    catalogueOnly:true, purchasable:false,
    previewStatus:{
      options:[
        { size:"S", color:"Black", retailPaise:89900, state:"sold" },
        { size:"L", color:"Black", retailPaise:89900, state:"available" },
      ], expires:Date.now()+60000, retailUntil:Date.now()+60000,
    },
  };
  const { requests } = await mockStorefront(context,[product]);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(fixture.url+"/product/"+product.id+"?colour=Black");
  await page.getByText("Notify me when available").first().click();
  const options = page.locator(".gd-stock-alert button");
  assert.deepEqual(await options.allTextContents(), ["S"]);
  await options.first().click();
  await page.locator(".gd-stock-alert [aria-pressed=true]").waitFor();
  if (process.env.ALERT_EVIDENCE) await page.screenshot({path:process.env.ALERT_EVIDENCE+"/fixture-stock-alert.png"});
  const current = () => page.evaluate(() => JSON.parse(localStorage.getItem("gymdrobe-stock-alerts")));
  assert.equal((await current())[0].size,"S");
  // A positive source snapshot on its own must never send an alert.
  product.previewStatus.options[0].state="available";
  await page.goto(fixture.url+"/notifications");
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("gymdrobe-stock-alerts"))[0].checked);
  assert.equal((await current())[0].ready,false);
  delete product.previewStatus;
  Object.assign(product,{ price:899, discount:0, catalogueOnly:false, purchasable:true, stock:2, variants:{Black:{S:1,L:1}} });
  await page.reload();
  await page.getByText("Available at last check",{exact:false}).first().waitFor();
  const row = page.locator("article").filter({hasText:"Test trackpants"}).first();
  assert.match(await row.getByRole("link",{name:"View product"}).getAttribute("href"), /colour=Black&size=S/);
  if (process.env.ALERT_EVIDENCE) await page.screenshot({path:process.env.ALERT_EVIDENCE+"/fixture-stock-recovered.png"});
  await row.getByRole("button",{name:"Remove stock alert"}).click();
  assert.equal((await current()).length,0);
  assert.equal(requests.filter(r => /reminder/.test(r.path) && r.method==="POST").length,0);
  assert.deepEqual(errors,[]);
  console.log("Passed opt-in, source-only hold, exact-variant recovery, notification link and removal.");
} finally {
  await browser?.close();
  await fixture.server.close();
}
