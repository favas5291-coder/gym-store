import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mockStorefront, startStorefrontFixture } from "./storefront-fixture.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");

// Admin-only fixture. No catalogue writes, orders, real tokens or outside requests.
const port = 19730;
process.env.VITE_API_URL = "http://127.0.0.1:" + port + "/api";
const fixture = await startStorefrontFixture(port);
const brandId = "111111111111111111111111";
const brands = [{ id: brandId, name: "Test Activewear" }, { id: "222222222222222222222222", name: "Test Sports" }];
const violations = [], calls = [];
let browser, failure, admin = false;
try {
  browser = await chromium.launch({ executablePath: process.env.GYMDROBE_CHROMIUM_PATH });
  const context = await browser.newContext({ serviceWorkers: "block" });
  const { user } = await mockStorefront(context, fixture.products, {signedIn:true});
  const respond = (route, fields) => route.fulfill({ json: { success:true, ...fields } });
  await context.route("**/api/auth/me", route => respond(route, {user: {...user,role: admin ? "admin" : "customer"}}));
  await context.route("**/api/admin/dashboard?**", route => respond(route,
    {stats:{},sales:{summary:{},points:[]},recentOrders:[]}));
  await context.route("**/api/admin/partner-imports/repair/preview**", route => respond(route, {rows: [], ready:true, published:0, candidates:0}));
  await context.route("**/api/admin/partner-imports", route => respond(route, {sources:brands}));
  await context.route("**/api/admin/partner-imports/" + brandId, route => respond(route,
    {source:{...brands[0],revision:1}, jobs:[], events:[], total:0, counts:{active:0}}));
  await context.route("**/api/admin/operations/marketplace?**", route => {
    const req = route.request();
    if (req.method() !== "GET" || !req.headers().authorization?.startsWith("Bearer fixture-token"))
      violations.push("Unexpected method or missing auth");
    const query = Object.fromEntries(new URL(req.url()).searchParams);
    calls.push(query);
    if (failure) return route.fulfill({status:failure, json:{success:false}});
    const { metric, period, brand, active } = query;
    const page = Number(query.page || 1);
    const asOf = "2026-04-08T06:30:00.000Z";
    const total = brand || active ? 1 : 2;
    return respond(route, {
      asOf, period, brands,
      counts:{brands:total, discovered: total*98, imported:total*90, added:period === "today" ? 3 : 0,
        adding:2, queued:6, attention:21, visible:total*90, shoppable:total*26, variants:null, activated:5,
        sold:1, held:total*90-total*26-1, mrp:21, unknown:1, errors:1, updated:79, inspected:86},
      jobs:[{id:"f".repeat(24), brand:brandId, name:brands[0].name, state:"running", mode:"import", active:true,
        inspected:52, expected:104, errors:0, adding:2, queued:6, current:"Fixture fitness tee", nextAction:"Check a sample SKU",
        activatedProducts:4, activatedVariants:8, stage:"import", methodA:50, methodB:2,
        recovered:2, duplicates:3, imported:4, updated:48, skipped:0, review:0,
        speed:50, startedAt:asOf, lastSuccess:asOf, nextRun:"2026-04-08T06:35:00.000Z"}],
      workers:[{id:"inventory", status:"Active", heartbeat:asOf, lastWork:asOf},
        {id:"pricing", status:"Active", heartbeat:"2026-04-08T06:26:00.000Z", lastWork:asOf}],
      detail:metric ? {metric, page, pages:2, total:21, rows:Array.from({length:page===1?20:1}, (_,i) => ({
        id:"id"+i, brand:brandId, brandName:brands[0].name, name:"Demo leggings "+(i+1+(page-1)*20),
        productId:null, state:"Held", reason:"Missing official MRP", owner:"Pricing lead",
        next:"Connect approved price list", at:asOf,
      }))} : null,
    });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", error => {console.error(error.message); violations.push(error.message);});
  await page.goto(fixture.url + "/admin");
  await page.waitForURL(fixture.url + "/");
  assert.equal(calls.length, 0);
  admin = true;
  await page.goto(fixture.url + "/admin");
  const panel = page.getByRole("region", {name:"Live Marketplace Operations"});
  const button = name => panel.getByRole("button",{name});
  const dialog = panel.getByRole("dialog");
  await button(/Products imported 180/).waitFor();
  await button(/Products added today 3/).waitFor();
  await button(/Adding now 2/).waitFor();
  await button(/Needs action 21/).waitFor();
  const before = calls.length;
  await page.waitForResponse(res => res.url().includes("/admin/operations/marketplace?"));
  assert.equal(calls.length, before+1);
  assert.ok(calls.every(c => !c.metric));
  await button("All metrics").click();
  await button(/Shoppable variants Unknown/).waitFor();
  const capture = async (width, which, target) => {
    await page.setViewportSize({width, height:width < 500 && target === panel ? 2400 : 1060});
    if (target === panel) {
      await panel.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
      if (width < 500 && await panel.locator(".gdlive-catalogue").isVisible()) assert.equal(await panel.locator(".gdlive-catalogue")
        .evaluate(el => getComputedStyle(el).gridTemplateColumns.split(" ").length), 2);
    }
    assert.ok(await target.evaluate(el => el.scrollWidth <= el.clientWidth));
    if (target === panel)
      assert.equal(await button(/Products imported/).evaluate(el => getComputedStyle(el).color), "rgb(16, 68, 59)");
    if (process.env.ACTIVITY_PROOF)
      await target.screenshot({path:process.env.ACTIVITY_PROOF+"/"+which+"-"+width+".png", animations:"disabled"});
  };
  for (const width of [1440,390]) await capture(width,"activity",panel);
  await button(/View activity/).click();
  await dialog.getByText(/Running · 50%/).waitFor();
  await dialog.getByText(/Check a sample SKU/).waitFor();
  await dialog.getByText(/Activated · 4 products · 8 variants/).waitFor();
  await dialog.getByText("No recent signal").waitFor();
  await dialog.getByText(/Recovered · 2 · Duplicates skipped · 3/).waitFor();
  assert.match(await dialog.innerText(), /Fixture fitness tee/);
  await capture(390,"jobs",dialog);
  await page.keyboard.press("Escape");
  assert.ok(await button(/View activity/).evaluate(el => el === document.activeElement));
  await button(/Awaiting MRP 21/).click();
  await dialog.getByText("Demo leggings 1", {exact:true}).waitFor();
  assert.equal(await dialog.getByRole("link").first().getAttribute("href"),
    "/admin/automatic-brand-importer?source="+brandId+"&missingEvidence=1");
  await capture(390,"matching-products",dialog);
  await dialog.getByRole("button",{name:"Next"}).click();
  await dialog.getByText("Demo leggings 21").waitFor();
  assert.equal(calls.at(-1).page,"2");
  await dialog.getByRole("button",{name:"Close activity"}).click();
  const refine = panel.locator(".gdlive-refine");
  await refine.locator("summary").click();
  await refine.getByLabel("Product or SKU").fill("000-XS");
  await refine.getByLabel("Last import method").selectOption("page");
  await refine.getByLabel("Restriction").selectOption("mrp");
  await refine.getByLabel("Last job").selectOption("f".repeat(24));
  await button("Apply filters").click();
  await button(/Needs action 21/).waitFor();
  assert.deepEqual(calls.at(-1),{period:"today",search:"000-XS",method:"page",restriction:"mrp",job:"f".repeat(24)});
  await capture(390,"filters",panel);
  await button("Clear filters").click();
  await button(/Products imported 180/).waitFor();
  await refine.locator("summary").click();
  await panel.getByLabel("Filter by brand").selectOption(brandId);
  await button(/Products imported 90/).waitFor();
  await panel.getByLabel("Activity period in India").selectOption("custom");
  await panel.getByLabel("From").fill("2022-01-02");
  await panel.getByLabel("Through").fill("2022-01-01");
  await panel.getByText(/end date must/).waitFor();
  await panel.getByLabel("Through").fill("2022-01-08");
  await button(/Added in period 0/).waitFor();
  await panel.getByLabel("Brands processing now").check();
  await button(/Added in period 0/).waitFor();
  assert.deepEqual(calls.at(-1),{period:"custom",brand:brandId,from:"2022-01-02",to:"2022-01-08",active:"1"});
  await capture(320,"custom",panel);
  failure = 503;
  await button("Refresh marketplace activity").click();
  await panel.getByRole("alert").waitFor();
  await button(/Products imported 90/).waitFor();
  await button(/View activity/).click();
  await dialog.getByText("Update unavailable").first().waitFor();
  assert.doesNotMatch(await dialog.innerText(), /Running/);
  await page.keyboard.press("Escape");
  failure = 403;
  await button("Refresh marketplace activity").click();
  await panel.getByText(/Sign in as an administrator/).waitFor();
  assert.equal(await button(/Products imported 90/).count(), 0);
  failure = 0;
  await page.goto(fixture.url + "/admin/automatic-brand-importer?source=" + brandId);
  await button(/Products imported 90/).waitFor();
  assert.equal(calls.at(-1).brand,brandId);
  await capture(390,"importer-activity",panel);
  assert.deepEqual(violations,[]);
  console.log("PASS admin guard, polling, activity filters, unknown counts, stale snapshots, worker status, details and pagination, importer and dashboard at 320/390/1440");
} finally {
  await browser?.close();
  await fixture.server.close();
}
