import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { createServer } from "vite";
import { readSheet } from "../src/utils/supplierSheet.js";

// Controlled local importer. No connection to supplier, store or payment systems.
const port = 19719;
const origin = "http://127.0.0.1:" + port;
process.env.VITE_API_URL = origin + "/api";
const server = await createServer({ logLevel: "error",
  server: { host: "127.0.0.1", port, strictPort: true } });
const source = { id:"brand1", name:"Fixture Activewear", brand:"Fixture Activewear",
  priceMode:"smart99", pricingBasis:"retail", currency:"INR", releaseWhenReady:true,
  contentApproved:true, repairEnabled:true, mrpDraftStatus:"complete", mrpAutomation:{mode:"auto"},
  autoPublish:true, showPending:true, syncStock:true, syncPrice:true, revision:1 };
const rows = ["in","out","partial","unknown"].map((stock,i) => ({
  key:"p_" + i, productId:"item" + i, name:"Test leggings " + i, url:"https://example.test/p/" + i,
  published:i===0, catalogueOnly:i!==0, stock, issues:i ? ["Supply verified MRP"] : [],
  variants:[{key:"v_" + i, sku:"SKU" + i, color:"Lavender", size:"M"}],
}));
const products = rows.map(({productId:id,name,catalogueOnly}) => ({
  id, _id:id, name, isActive:true, catalogueOnly, price:1199, stock:1, sizes:[], colors:[], category:"Leggings",
}));
const csv = "Brand,Product ID,Variant ID,SKU,Product,Colour,Size,URL,Currency,MRP\r\n" +
  "Fixture,p_1,v_1,SKU1,Test leggings 1,Lavender,M,https://example.test/p/1,INR,";
const sharedCsv = "Product ID,URL,Currency,MRP for all variants (INR)\r\np_1,https://example.test/p/1,INR,";
const packet = { csv, groupRequest:{csv:sharedCsv,count:1}, filename:"fixture.csv", draft:"Please confirm current Indian MRPs.", count:1,
  products:1, excluded:2, warnings:["Two variant identities need review."] };
const salesReadiness = {
  asOf:"2026-12-15T11:55:00.000Z",visible:4,shoppable:1,soldOut:0,paused:3,
  inStockRestricted:1,verifiedVariants:1,shoppableVariants:1,totalVariants:4,missingVariants:3,missingProducts:3,
  reasons:[{label:"MRP evidence required",count:3}],
  pageOutcomes:{evidence:1,missing:1,conflict:0,failed:0,unrecorded:2},
  recovered:{today:0,week:1,month:2},autoRelease:true,nextCheck:null,
};
let browser, empty = false;
const violations = [];
const jobs = [], activationRequests = [];
let detailReads = 0, progressReads = 0;
const scan = { id:"run1", active:true, mode:"activate", state:"queued", inspectedProducts:0,
  inspectedVariants:0, expectedProducts:4, errors:0 };
try {
  await server.listen();
  browser = await chromium.launch({executablePath:process.env.GYMDROBE_CHROMIUM_PATH});
  const page = await browser.newPage({ serviceWorkers:"block" });
  page.setDefaultTimeout(18000);
  page.on("pageerror", e => { console.error(e.message); violations.push(e.message); });
  await page.addInitScript(() => localStorage.setItem("gymdrobe-auth-token","test-admin"));
  await page.route("**/*", route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const send = obj => route.fulfill({json:{success:true,...obj}});
    const path = url.pathname.replace("/api/admin/partner-imports", "");
    if (path.startsWith("/supplier-request/") && req.method() !== "GET") violations.push(path);
    if (path === "/api/auth/me") return send({user:{id:"demo", role:"admin",name:"Test Admin"}});
    if (path === "/api/admin/operations/marketplace") {
      assert.equal(req.method(), "GET");
      assert.equal(url.searchParams.get("brand"),source.id);
      return send({asOf:salesReadiness.asOf, brands:[{id:source.id,name:source.name}],
        counts:{imported:products.length, added:0, adding:0, shoppable:salesReadiness.shoppable},
        jobs:jobs.length ? [{...scan,brand:source.id,name:source.name}] : [], workers:[]});
    }
    if (path === "") return send({sources:[source]});
    if (path === "/brand1") {
      detailReads++;
      return send({source, jobs, events:[], total:rows.length, counts:{active:1},scan:jobs.length ? scan : null});
    }
    if (path === "/repair/progress") {
      progressReads++;
      assert.equal(req.method(),"GET");
      assert.equal(url.searchParams.get("source"),source.id);
      assert.equal(req.headers().authorization,"Bearer test-admin");
      return send({scan,job:jobs[0],revision:source.revision});
    }
    if (path === "/repair/preview") return send({rows,ready:true,published:1,candidates:0,salesReadiness,
      catalogueAlerts:[{id:"manual1", name:"Test leggings 2", reason:"Same name on another listing."}]});
    if (path === "/repair/activate") {
      assert.equal(req.method(), "POST");
      assert.equal(req.headers().authorization, "Bearer test-admin");
      activationRequests.push(req.postDataJSON());
      jobs.push({_id:"run1", active:true, status:"queued", mode:"activate", existingOnly:true, issues:[],
        discovered:0, expected:4, published:0, activatedVariants:0, review:0, failed:0});
      return send({job:"run1",scheduled:true,joined:false});
    }
    if (path === "/repair/verify" || path === "/repair/apply") violations.push(path);
    if (path.endsWith("/missing-evidence")) {
      assert.equal(req.headers().authorization, "Bearer test-admin");
      return send(empty ? { count:0, warnings:["No exportable variants."] } : packet);
    }
    return send({products});
  });
  await page.goto(origin + "/admin/automatic-brand-importer?source=brand1&missingEvidence=1");
  await page.getByText("Waiting for official MRP evidence", {exact:true}).waitFor();
  await page.getByText(packet.warnings[0]).waitFor();
  assert.match(await page.locator(".pub-stock-note").innerText(), /1 in stock · 1 partly sold out · 1 sold out · 1 unknown/);
  assert.equal(await page.locator(".pub-evidence a").getAttribute("href"), "/admin/operations?brand=brand1");
  const download = async name => {
    const got = page.waitForEvent("download");
    await page.getByRole("button",{name}).click();
    const file = await got;
    return readFile(await file.path(), "utf8");
  };
  await page.getByText("Find a variant in this request").click();
  const finder = page.locator(".pub-find");
  const search = finder.getByRole("searchbox", {name:"Product, colour, SKU or ID"});
  await search.fill("missing SKU");
  await finder.getByText(/No matching options/).waitFor();
  await search.fill("lavender sku1");
  await finder.getByRole("combobox", {name:"Exact size"}).selectOption("M");
  assert.match(await finder.locator("li").innerText(), /SKU SKU1 · v_1/);
  assert.match(await finder.locator("li").innerText(), /Lavender · M/);
  assert.equal(await download("Download shared MRP form (1 product)"),sharedCsv);
  const result = await download("Download missing MRPs (CSV)");
  assert.equal(result,csv);
  const file = new File([result + "1299"], "received.csv");
  assert.equal(await readSheet(file,rows), "v_1,1299");
  await page.getByText("Review supplier draft").click();
  assert.equal(await download("Download supplier draft (TXT)"),packet.draft);
  const report = page.getByRole("region",{name:"Sales readiness"});
  assert.match(await report.innerText(),/1 of 4 variants verified/);
  assert.match(await report.innerText(),/Shoppable variants · 1/);
  await report.locator("summary").click();
  const metric = label => report.locator("dl > div").filter({has:page.getByText(label,{exact:true})}).locator("dd").innerText();
  assert.equal(await metric("MRP evidence required"),"3");
  assert.equal(await metric("Unknown outcome"),"2");
  assert.equal(await metric("Today"),"0");
  assert.equal(await metric("This week"),"1");
  assert.equal(await metric("This month"),"2");
  assert.match(await report.innerText(),/Next check · Unknown/);
  for (const width of [390,1440]) {
    await page.setViewportSize({width,height:960});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
    if (process.env.IMPORTER_PROOF) {
      await page.evaluate(() => window.scrollTo({top:0,behavior:"instant"}));
      await page.waitForFunction(() => window.scrollY === 0);
      await page.screenshot({fullPage:true, path:process.env.IMPORTER_PROOF + "/importer-" + width + ".png"});
    }
  }
  empty = true;
  await page.getByRole("button",{name:"Close MRP request"}).click();
  await page.getByRole("button",{name:"Review missing MRPs for this brand"}).click();
  await page.getByText("No exportable variants.").waitFor();
  assert.equal(await page.locator(".pub-find").count(), 0);
  assert.equal(await page.locator("#evidence-files [download], #evidence-files button:has-text('Download')").count(),0);
  const activate = page.getByRole("button", {name:"Verify and Activate Eligible Products", exact:true});
  await page.locator("#brand-advanced > summary").click();
  await page.getByText("Settings preview",{exact:true}).waitFor();
  await page.getByText("Review manual listings outside this import (1)").click();
  await page.getByText(/A matching brand or name alone/).waitFor();
  await page.getByRole("button", {name:/Go to live verification/}).click();
  assert.equal(activationRequests.length, 0);
  await activate.click();
  await report.getByText(/Previous snapshot/).waitFor();
  const running = page.getByRole("button", {name:"Verifying and activating eligible products…"});
  await running.waitFor();
  assert.equal(await running.isDisabled(),true);
  assert.equal(await activate.count(),0);
  await page.reload();
  await running.waitFor();
  assert.equal(await activate.count(),0);
  const loaded = detailReads;
  await page.getByText("Queued",{exact:true}).first().waitFor();
  Object.assign(scan,{state:"running",inspectedProducts:2,inspectedVariants:2,elapsedMs:5000,productsPerMinute:24});
  await page.locator(".pub-scan").getByText("Running · 50%").waitFor();
  assert.equal(loaded,detailReads);
  assert.ok(progressReads > 0);
  Object.assign(scan,{active:false,state:"completed",complete:true,inspectedProducts:4,inspectedVariants:4});
  Object.assign(jobs[0],{active:false,status:"needs-review",discovered:4,published:0,
    activatedVariants:0,review:3,updatedAt:salesReadiness.asOf});
  salesReadiness.shoppableVariants = null;
  await page.getByText("Last live check · Needs review").waitFor();
  assert.match(await page.locator(".pub-activation-result").innerText(),
    /Newly activated products · 0 · Newly shoppable variants · 0 · Held for review · 3/);
  await report.getByText(/Shoppable variants · Unknown/).waitFor();
  await activate.waitFor();
  source.awaitingPublication = true;
  await page.reload();
  await report.waitFor();
  assert.equal(await activate.count(),0);
  // A complete scan can leave 1,318 variants awaiting official evidence.
  // This is a synthetic visual regression fixture, never a live measurement.
  source.awaitingPublication = false;
  source.name = "Activewear · Test catalogue";
  rows.length = products.length = 0;
  for (let i = 0; i < 90; i++) {
    const id = "demo" + i;
    const name = "Test product " + i;
    const variants = Array.from({length:i === 0 ? 7 : i < 34 ? 14 : i < 89 ? 15 : 31},
      (_,j) => ({sku:id + "-" + j, key:"v_" + id + "-" + j}));
    rows.push({name, productId:id, key:"p_" + i, variants, published:i===0, catalogueOnly:i!==0,
      stock:i < 34 ? "in" : i < 89 ? "partial" : "out", issues:i ? ["Supply verified MRP"] : []});
    products.push({id,_id:id,name,isActive:true,catalogueOnly:i!==0,price:499,stock:1,sizes:[],colors:[]});
  }
  Object.assign(salesReadiness,{visible:90,paused:89,inStockRestricted:88,verifiedVariants:7,
    totalVariants:1325,shoppableVariants:7,missingVariants:1318,missingProducts:89,
    reasons:[{label:"Verified MRP needed",count:89}],
    pageOutcomes:{missing:90,evidence:0,failed:0,conflict:0,unrecorded:0}});
  Object.assign(scan,{mode:"sync",inspectedProducts:90,expectedProducts:90,inspectedVariants:1325,
    activatedProducts:0,activatedVariants:0,elapsedMs:45000,productsPerMinute:120,lastSuccess:salesReadiness.asOf,nextRun:"2026-12-15T12:00:00Z"});
  Object.assign(jobs[0],{mode:"sync",discovered:90,expected:90,review:89});
  await page.goto(origin + "/admin/automatic-brand-importer?source=brand1");
  await report.getByText(/7 of 1,325 variants verified/).waitFor();
  await page.locator(".pub-scan").getByText("Completed · 100%").waitFor();
  await page.getByRole("region",{name:"Live Marketplace Operations"}).getByRole("button",{name:/Products imported 90/}).waitFor();
  assert.equal(await report.locator("progress").count(),0);
  assert.match(await report.innerText(),/1,318 variants awaiting MRP across 89 products/);
  assert.match(await report.innerText(),/Shoppable variants · 7/);
  for (const width of [390,1440]) {
    await page.setViewportSize({width,height:960});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
    if (process.env.IMPORTER_PROOF) {
      await page.evaluate(() => window.scrollTo({top:0,behavior:"instant"}));
      await page.waitForFunction(() => window.scrollY === 0);
      await page.screenshot({fullPage:true,path:process.env.IMPORTER_PROOF + "/verification-" + width + ".png"});
    }
  }
  await report.getByRole("button",{name:/Connect official prices/}).click();
  assert.equal(await page.locator("#prices").evaluate(el => el.open),true);
  assert.deepEqual(activationRequests,[{source:"brand1",revision:1}]);
  assert.deepEqual(violations,[]);
  console.log("PASS importer stock, CSV round trip, preview-only draft, live activation, reload, held variants, approval gating, 390/1440");
} finally {
  await browser?.close();
  await server.close();
}
