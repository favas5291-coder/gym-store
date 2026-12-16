// Synthetic, authenticated importer. No live supplier pages, writes or payments.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mockStorefront, startStorefrontFixture } from "./storefront-fixture.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const port = 19767;
process.env.VITE_API_URL = "http://127.0.0.1:" + port + "/api";
const fixture = await startStorefrontFixture(port);
const source = { id:"111111111111111111111111", name:"Test Activewear", brand:"Test Activewear", currency:"INR",
  priceMode:"smart99", pricingBasis:"retail", revision:1, contentApproved:true, repairEnabled:true,
  mrpAutomation:{mode:"auto"}, autoPublish:true, syncStock:true, syncPrice:true };
const asOf = "2026-12-15T11:55:00.000Z";
const tee = { source:"1299.00", price:1399, key:"v_34792", sku:"HD-BLK-XS", option:"Black XS",
  comparisonPrice:1699, comparisonBasis:"compare_at", compareAt:1699, discount:17,
  mrp:null, verificationStatus:"missing", lastCheckedAt:asOf, availability:true, shoppable:false,
  blockers:["Verified MRP needed"] };
const cap = {source:349, price:499, key:"v_21107", sku:"SC-BRN", option:"Brown", comparisonPrice:999,
  comparisonBasis:"mrp", discount:50, mrp:999, mrpMethod:"Official variant page", verificationStatus:"verified",
  evidenceURL:"https://example.test/p/1?variant=21107", lastCheckedAt:asOf,
  evidenceAt:asOf, evidenceUntil:"2027-01-01T00:00:00Z", availability:true, shoppable:true, blockers:[]};
const rows = [
  {name:"Off Duty Oversize Hoodie", category:"Hoodies", variants:[
    {...tee,key:"v_34791",sku:"HD-BLK-S",option:"Black S",source:1399,price:1499,
      comparisonPrice:1899, compareAt:1899, discount:21, availability:false, blockers:["Sold out","Verified MRP needed"]},
    tee],issues:["Supply verified MRP"], verifiedVariants:0,missingVariants:2,shoppableVariants:0},
  {name:"Signature Cap",category:"Caps",variants:[cap],issues:[],verifiedVariants:1,missingVariants:0,shoppableVariants:1},
].map((r,i) => ({...r,brand:source.name,key:"p_"+i,productId:"item"+i,stock:i ? "in" : "partial",published:i===1,
  catalogueOnly:i===0,url:"https://example.test/p/"+i}));
const salesReadiness = {asOf,visible:2,shoppable:1,soldOut:0,paused:1,inStockRestricted:1,
  verifiedVariants:1,shoppableVariants:1,totalVariants:3,missingVariants:2,missingProducts:1};
const mrp = {verified:1,missing:1,priced:2,verifiedVariants:1,variants:3,missingVariants:2,shoppableVariants:1};
const violations = [];
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.GYMDROBE_CHROMIUM_PATH});
  const context = await browser.newContext({serviceWorkers:"block"});
  const {user} = await mockStorefront(context,fixture.products,{signedIn:true});
  const respond = (route, fields) => route.fulfill({json:{success:true,...fields}});
  await context.route("**/api/auth/me",route => respond(route,{user:{...user,role:"admin"}}));
  await context.route("**/api/admin/operations/marketplace?**", route => respond(route,{
    asOf, brands:[{id:source.id,name:source.name}], counts:{imported:2,added:0,adding:0,shoppable:1}, jobs:[],workers:[]}));
  await context.route("**/api/admin/partner-imports**/*", route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() !== "GET" && !path.endsWith("/repair/preview")) violations.push(path);
    if (path.endsWith("/repair/preview")) return respond(route,{rows,ready:true,published:1,candidates:0,mrp,salesReadiness});
    if (path.endsWith(source.id)) return respond(route,{source,jobs:[],events:[],total:2,counts:{active:1}});
    return respond(route,{});
  });
  await context.route("**/api/admin/partner-imports", route => respond(route,{sources:[source]}));
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror",error => violations.push(error.message));
  await page.goto(fixture.url+"/admin/automatic-brand-importer?source="+source.id);
  await page.getByRole("button",{name:"Review prices by option"}).click();
  const list = page.locator("#product-review");
  const hoodie = list.locator("article").first();
  const hat = list.locator("article").last();
  await hoodie.getByText("₹1,399",{exact:true}).waitFor();
  assert.match(await hoodie.innerText(), /From ₹1,399 to ₹1,499/);
  assert.match(await hoodie.innerText(), /17% below the brand’s compare-at/);
  assert.match(await hoodie.innerText(), /Verified MRP needed/);
  assert.doesNotMatch(await hoodie.innerText(), /% off|₹999/i);
  assert.match(await hat.innerText(), /₹999 · Verified/);
  assert.match(await hat.innerText(), /50% below verified mrp/i);
  await hat.locator("summary").click();
  assert.equal(await hat.getByRole("link",{name:"View original option"}).getAttribute("href"),cap.evidenceURL);
  assert.match(await hat.innerText(), /Evidence dated · 15 Dec 2026/);
  assert.match(await hat.innerText(), /Valid until · 1 Jan 2027/);
  assert.match(await page.locator("#mrp").innerText(), /1 of 3 options with verified MRP/);
  assert.match(await page.locator("#mrp").innerText(), /1 shoppable options?/);
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:1900});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.PRICE_PROOF)
      await list.screenshot({path:process.env.PRICE_PROOF+"/option-pricing-"+width+".png",animations:"disabled"});
  }
  await hoodie.getByRole("combobox").selectOption("0");
  assert.match(await hoodie.innerText(), /21% below the brand’s compare-at/);
  assert.match(await hoodie.innerText(), /Sold out/);
  assert.doesNotMatch(await hoodie.innerText(), /17%|₹1,699/);
  await list.getByRole("searchbox").fill("HD-BLK-XS");
  assert.equal(await list.locator("article").count(),1);
  assert.match(await hoodie.innerText(), /17% below the brand’s compare-at/);
  await list.getByRole("button",{name:"Add official prices"}).click();
  assert.ok(await page.locator("#prices").evaluate(el => el.open));
  assert.deepEqual(violations,[]);
  console.log("PASS importer preview exact option, comparison basis, evidence dates, SKU search, official source link and responsive layout");
} finally {
  await browser?.close();
  await fixture.server.close();
}
