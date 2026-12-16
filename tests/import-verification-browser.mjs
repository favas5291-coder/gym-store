// Isolated screen fixture. Backend transactions are exercised by partner-import-browser.mjs.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mockStorefront, startStorefrontFixture } from "./storefront-fixture.mjs";
const port = 19792;
process.env.VITE_API_URL = "http://127.0.0.1:" + port + "/api";
const fixture = await startStorefrontFixture(port);
const id = "111111111111111111111111";
const asOf = "2026-12-15T11:55:00.000Z";
const source = { id, name:"Test Brand", origin:"https://brand.example", platform:"", feed:"", revision:1,
  mrpAutomation:{mode:"auto"}, interval:5, awaitingPublication:true };
const verification = { pending:false, stage:"detection", issue:"no-catalogue", lastGood:null, retryable:0 };
const job = { _id:"scan1", active:false, mode:"prepare", status:"failed", createdAt:asOf, discovered:0 };
const detail = { source, verification, jobs:[job], counts:{active:0}, total:0, events:[] };
const row = { key:"p_1", stock:"in", name:"Synthetic Tee", price:799, issues:[], variants:[
  { key:"v_1", option:"Black S", price:799, source:699, mrp:999, compareAt:899,
    comparisonBasis:"mrp", comparisonPrice:999, verificationStatus:"verified" }],
  mrpVerified:true,verifiedVariants:1,missingVariants:0,shoppableVariants:0 };
const preview = { rows:[row], published:0, ready:true, candidates:1, mrp:{verified:1,variants:1,
  verifiedVariants:1, missingVariants:0,missing:0,priced:1,shoppableVariants:0} };
const calls = [], violations = [];
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.GYMDROBE_CHROMIUM_PATH});
  const context = await browser.newContext({ serviceWorkers:"block" });
  const {user} = await mockStorefront(context,fixture.products,{ signedIn:true });
  const respond = (route,fields) => route.fulfill({ json:{success:true,...fields} });
  await context.route("**/api/auth/me",route => respond(route,{user:{...user,role:"admin"}}));
  await context.route("**/api/admin/operations/marketplace?**",route =>
    respond(route,{asOf,brands:[source],counts:{imported:detail.total,adding:0,added:0,shoppable:0},
      jobs:[],workers:[{id:"inventory",status:"Active",heartbeat:asOf,lastWork:asOf}]}));
  await context.route("**/api/admin/partner-imports**",route => {
    const req = route.request();
    const path = new URL(req.url()).pathname.split("partner-imports")[1];
    if (req.method() !== "GET" && path !== "/repair/preview") calls.push([path,req.postDataJSON()]);
    if (!path) return respond(route,{sources:[source]});
    if (path === "/"+id) return respond(route,detail);
    if (path === "/supplier-request/"+id && req.method() === "GET") return respond(route,{request:null});
    if (path === "/automation") return respond(route,{orders:{pending:2,urgent:1,lastCheck:asOf}});
    if (path === "/repair/preview") return respond(route,preview);
    if (path === "/repair/verify" || path === "/repair/retry") {
      const retry = path.endsWith("retry");
      verification.pending = true;
      verification.stage = retry ? "retry" : "import";
      return respond(route,{scheduled:true,job:job._id,joined:!retry,followUp:!retry});
    }
    violations.push(path);
    return respond(route,{});
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("pageerror",error => violations.push(error.message));
  const url = fixture.url+"/admin/automatic-brand-importer?source=";
  await page.goto(url+"missing");
  await page.getByText(/This saved brand is unavailable/).waitFor();
  assert.equal(await page.locator("#verification").count(),0);
  await page.getByLabel("Connected brand").selectOption(id);
  const pane = page.locator("#verification");
  const verify = pane.getByRole("button",{name:"Connect, import and verify"});
  const retry = pane.getByRole("button",{name:/Retry failed items/});
  await pane.getByText("No catalogue detected").waitFor();
  assert.match(await pane.innerText(),/Not checked/);
  assert.equal(await retry.isDisabled(),true);
  await page.getByRole("button",{name:"Shoppable products Not checked"}).waitFor();
  await pane.getByRole("button",{name:"Review connection"}).click();
  assert.ok(await page.locator("#catalogue-connection").evaluate(el => el.open));
  const save = page.getByRole("button",{name:"Save settings",exact:true});
  assert.equal(await save.isDisabled(),true);
  const feed = page.getByLabel("Authorized feed URL",{exact:true});
  await feed.fill("https://brand.example/prices.csv");
  assert.equal(await save.isDisabled(),false);
  await feed.clear();
  assert.equal(await save.isDisabled(),true);
  Object.assign(job,{mode:"import",active:true,status:"running"});
  Object.assign(verification,{issue:null});
  await page.reload();
  await pane.getByText(/Queue price verification/).waitFor();
  await verify.click();
  await pane.getByText(/Pending checks will continue/).waitFor();
  assert.equal(await verify.isDisabled(),true);
  assert.deepEqual(calls,[["/repair/verify",{source:id,revision:1}]]);
  source.platform = "shopify";
  source.lastSuccess = asOf;
  detail.total = 1;
  Object.assign(job,{mode:"prepare",status:"partial",active:false,discovered:1,methodA:1,methodB:0,duplicates:2});
  Object.assign(verification,{pending:false,stage:"verification",issue:"partial",retryable:1,
    lastGood:{at:asOf,products:1,variants:1,verified:1,missing:0}});
  await page.reload();
  await pane.getByText("Scan incomplete").waitFor();
  await pane.getByText(/Last valid check/).waitFor();
  await pane.getByRole("button",{name:/Ready for approval.*1/}).waitFor();
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:1050});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
    if (process.env.IMPORTER_PROOF) await pane.screenshot({path:process.env.IMPORTER_PROOF+"/repair-"+width+".png"});
  }
  await pane.getByRole("button",{name:/Bulk import/}).click();
  await page.getByText(/Duplicate rows prevented 2/).waitFor();
  await pane.getByRole("button",{name:/MRP verified/}).click();
  const review = page.locator("#product-review");
  assert.equal(await review.getByLabel("Filter products").inputValue(),"Fully verified");
  for (const price of ["₹699","₹799","₹899","₹999 · Verified"])
    await review.getByText(price,{exact:true}).waitFor();
  await page.getByRole("button",{name:"All metrics"}).click();
  await page.getByText(/Worker health · inventory · Active/).waitFor();
  await page.getByRole("link",{name:/Awaiting purchase · 2 items/}).waitFor();
  await retry.click();
  await pane.getByText(/Retrying failed items/).waitFor();
  assert.equal(await retry.isDisabled(),true);
  assert.deepEqual(calls.slice(1),[["/repair/retry",{source:id,revision:1}]]);
  assert.deepEqual(violations,[]);
  console.log("PASS missing source isolation, unconfirmed counts, join, independent retry, method history, price separation, worker and order metrics, mobile and desktop");
} finally {
  await browser?.close();
  await fixture.server.close();
}
