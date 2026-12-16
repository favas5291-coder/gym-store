// Isolated screen fixture. Backend transactions are exercised by partner-import-browser.mjs.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mockStorefront, startStorefrontFixture } from "./storefront-fixture.mjs";
const port = 19792;
process.env.VITE_API_URL = "http://127.0.0.1:" + port + "/api";
const fixture = await startStorefrontFixture(port);
const id = "111111111111111111111111";
const asOf = "2025-12-15T11:55:00.000Z";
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
const draft = {_id:"222222222222222222222222",origin:"https://new.example",status:"queued",active:true};
let canStage = false;
const batches = "/"+id+"/import-batches";
const batch = { id:"1234567890abcdef12345678", mode:"import", at:asOf, added:1, changed:2, held:0 };
const previewUndo = {canUndo:true,token:"approved-preview",rows:[
  {name:"Tee",restore:["description"],protected:["price"],hold:true},
]};
let connection = {valid:false, type:"feed", stage:"catalogue", issue:"policy-unknown",
  checkedAt:asOf, fields:["secret-value"], detail:"secret-value"};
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
  await context.route("**/api/**/suppliers?**",route => respond(route,{suppliers:[],page:1,pages:1,total:0}));
  await context.route("**/api/admin/partner-imports**",route => {
    const req = route.request();
    const path = new URL(req.url()).pathname.split("partner-imports")[1];
    if (req.method() !== "GET" && path !== "/repair/preview") calls.push([path,req.postDataJSON()]);
    if (!path && req.method() === "POST") return respond(route,{setupRequired:true, canStage});
    if (!path) return respond(route,{sources:[source]});
    if (path === "/"+id) return respond(route,detail);
    if (path === "/supplier-request/"+id && req.method() === "GET") return respond(route,{request:null});
    if (path === "/automation") return respond(route,{orders:{pending:2,urgent:1,lastCheck:asOf}});
    if (path === batches) return respond(route,{batches:[batch],difference:{...batch, unchanged:1,complete:true, absent:0}});
    if (path === batches+"/"+batch.id) return respond(route,{preview:previewUndo});
    if (path === batches+"/"+batch.id+"/undo") {
      batch.undone = true;
      return respond(route,{restored:1, protected:1, held:1});
    }
    if (path === "/drafts" && req.method() === "POST")
      return respond(route,{results:[{id:draft._id,origin:draft.origin,queued:true}]});
    if (path === "/drafts") return respond(route,{drafts:canStage ? [draft] : []});
    if (path === "/repair/test-connection") return respond(route,{connection});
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
  let fullIndexReads = 0;
  page.on("request", request => {
    const u = new URL(request.url());
    if (request.method() === "GET" && u.pathname === "/api/products" &&
        !u.searchParams.has("view")) fullIndexReads++;
  });
  const url = fixture.url+"/admin/automatic-brand-importer?source=";
  await page.goto(url+"missing");
  await page.getByText(/This saved brand is unavailable/).waitFor();
  assert.equal(await page.locator("#verification").count(),0);
  await page.getByLabel("Connected brand").selectOption(id);
  const pane = page.locator("#verification");
  const verify = pane.getByRole("button",{name:"Import all products", exact:true});
  const retry = pane.getByRole("button",{name:/Retry failed items/});
  await pane.getByText("No catalogue detected").waitFor();
  assert.match(await pane.innerText(),/Not checked/);
  assert.equal(await retry.count(),0);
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

  // A saved feed can point at the homepage even though no catalogue was read.
  source.platform = "feed";
  source.feed = source.origin + "/";
  verification.issue = "homepage";
  verification.stage = "catalogue";
  await page.reload();
  await pane.getByText("Website address saved as a feed").waitFor();
  const test = pane.getByRole("button",{name:"Test connection"});
  await test.click();
  const result = pane.getByRole("region",{name:"Connection test result"});
  await result.getByText("Access policy unavailable").waitFor();
  assert.match(await result.innerText(), /Catalogue access/);
  assert.equal(await pane.getByText("Not checked",{exact:true}).count(),4);
  assert.doesNotMatch(await pane.innerText(), /secret-value/);
  assert.deepEqual(calls.splice(0), [["/repair/test-connection",{source:id,revision:1}]]);
  for (const width of [1440,390]) {
    await page.setViewportSize({width,height:1050});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
    if (process.env.IMPORTER_PROOF) await pane.screenshot({path:process.env.IMPORTER_PROOF+"/connection-"+width+".png"});
  }
  await pane.getByRole("button",{name:"Use catalogue file"}).click();
  await page.locator(".dc-panel textarea").waitFor();
  assert.equal(await page.locator(".dc-panel textarea").inputValue(),source.origin);
  await page.getByRole("button",{name:"Use catalogue file"}).click();
  connection = { valid:true, type:"feed", stage:"complete", checkedAt:asOf,
    fields:["name","sku","currency","secret-value","price","stock"] };
  await test.click();
  await result.getByText("Catalogue readable").waitFor();
  assert.match(await result.innerText(),/name · sku · currency · price · stock/);
  assert.doesNotMatch(await pane.innerText(),/secret-value/);
  if (process.env.IMPORTER_PROOF) await pane.screenshot({path:process.env.IMPORTER_PROOF+"/valid-feed.png"});
  // Connection tests neither change saved settings nor publish listings.
  assert.equal(calls.splice(0).length,1);
  assert.ok(await verify.isEnabled());
  source.platform = "";
  source.feed = "";

  Object.assign(job,{mode:"import",active:true,status:"running"});
  Object.assign(verification,{issue:null});
  await page.reload();
  await pane.getByText(/Queue price verification/).waitFor();
  await verify.click();
  await pane.getByText(/Pending checks will continue/).waitFor();
  assert.equal(await verify.isDisabled(),true);
  assert.deepEqual(calls,[["/repair/verify",{source:id,revision:1}]]);
  assert.equal(fullIndexReads,0,"unconnected and in-progress imports must not read the full public catalogue");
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
  assert.equal(await retry.count(),0);
  assert.deepEqual(calls.slice(1),[["/repair/retry",{source:id,revision:1}]]);
  source.paused = true;
  verification.pending = false;
  await page.reload();
  await page.locator("#brand-advanced > summary").click();
  await page.locator("#advanced > summary").click();
  const panel = page.locator(".pi-batches");
  await panel.locator("summary").click();
  await panel.getByRole("button",{name:"Preview reversal"}).click();
  await panel.getByText("Restore · description").waitFor();
  await panel.getByText("Keep · price").waitFor();
  const reverse = panel.getByRole("button",{name:"Reverse this batch"});
  assert.equal(await reverse.isDisabled(),true);
  await panel.getByRole("checkbox").check();
  if (process.env.IMPORTER_PROOF) {
    await page.setViewportSize({width:1440,height:1250});
    await panel.evaluate(node=>node.scrollIntoView({block:"center"}));
    await panel.screenshot({path:process.env.IMPORTER_PROOF+"/batch-preview.png"});
  }
  await reverse.click();
  await panel.getByText("Reversed",{exact:true}).waitFor();
  assert.deepEqual(calls.slice(2),[[batches+"/"+batch.id+"/undo",{token:previewUndo.token}]]);
  await page.getByLabel("Connected brand").selectOption("new");
  const website = page.getByLabel("Official brand website");
  const submit = page.locator(".pi-brand-form").getByRole("button",{name:"Import all products",exact:true});
  await website.fill("https://ambiguous.example");
  await submit.click();
  await page.getByLabel("Supplier",{exact:true}).waitFor();
  assert.equal(calls.filter(([path])=>path==="/drafts").length,0);
  canStage = true;
  await website.fill(draft.origin + "/collections/new");
  await submit.click();
  await page.getByText(/Private import queued/).waitFor();
  await page.getByRole("button",{name:"View draft progress"}).click();
  await page.locator("#draft-"+draft._id).waitFor();
  await page.locator("#draft-"+draft._id+":focus").waitFor();
  await page.getByRole("button",{name:"Set up supplier",exact:true}).click();
  await page.getByLabel("Supplier",{exact:true}).waitFor();
  assert.deepEqual(calls.filter(([path])=>path==="/drafts"),[["/drafts",{urls:[draft.origin+"/collections/new"]}]]);
  // A completed import still checks the actual storefront once for this revision.
  source.paused = false;
  preview.published = 1;
  Object.assign(row,{published:true,productId:fixture.products[0]._id});
  Object.assign(job,{mode:"import",status:"complete",active:false});
  await page.goto(url+id);
  await page.getByText("Store sold out",{exact:false}).first().waitFor();
  assert.equal(fullIndexReads,1,"published rows require exactly one public verification");
  assert.deepEqual(violations,[]);
  console.log("PASS one-click private staging, ambiguous supplier hold, redacted connection tests, file fallback, confirmed reversal, missing source isolation, unconfirmed counts, join, independent retry, method history, price separation, worker and order metrics, mobile and desktop");
} finally {
  await browser?.close();
  await fixture.server.close();
}
