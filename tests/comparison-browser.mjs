import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startStorefrontFixture, mockStorefront } from "./storefront-fixture.mjs";

process.env.VITE_API_URL = "http://127.0.0.1:4497/api";
const fixture = await startStorefrontFixture(4497);
const products = ["Echo", "Aurora", "Radius", "Paper", "Point"].map((brand,i) => ({
  ...fixture.products[0], id: String(i + 1).padStart(24,"0"),
  image: fixture.products[0].images[i%3], images: [fixture.products[0].images[i%3]], colorImages: [],
  brand, name: brand + " Training Tee", price: 599 + i*100, discount: 0, colors:["Black"], sizes:["M"],
  variants:{Black:{M:1}}, material: "Cotton", specifications: { Fit: "Regular" },
}));
const browser = await chromium.launch({ executablePath: process.env.GYMDROBE_CHROMIUM_PATH });
try {
  const context = await browser.newContext({ viewport:{width:390,height:844}, reducedMotion:"reduce" });
  await mockStorefront(context,products);
  const page = await context.newPage();
  const errors = [];
  let catalogueReads = 0;
  page.on("request", req => {
    if (new URL(req.url()).pathname === "/api/products") catalogueReads++;
  });
  page.on("pageerror", err => { console.error(err.message); errors.push(err.message); });
  page.setDefaultTimeout(18000);
  await page.goto(fixture.url + "/compare");
  const section = page.locator(".gd-compare");
  const button = name => section.getByRole("button",{name,exact:true});
  await button("Add product").waitFor();
  assert.equal(catalogueReads, 0, "empty comparisons do not download the catalogue");
  for (const p of products.slice(0,2)) {
    await button("Add product").click();
    await page.locator(".gd-picker button").filter({hasText:p.name}).click();
  }
  await page.getByText("Lowest in stock").waitFor();
  assert.equal(await page.locator(".comparison-table thead th").count(),3);
  for (const width of [320,390,768,1440]) {
    await page.setViewportSize({width,height:900});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
    if (process.env.GD_SCREENSHOTS) await page.screenshot({path:process.env.GD_SCREENSHOTS + "/fixture-compare-" + width + ".png"});
  }
  await section.getByLabel("Show only differences").check();
  assert.equal(await section.getByText("Material",{exact:true}).count(),0);
  await page.evaluate(() => Object.defineProperty(navigator,"share",{
    value: ({url}) => { window.sharedComparison = url; },
  }));
  await button("Share").click();
  const link = new URL(await page.evaluate(() => window.sharedComparison));
  assert.equal(link.searchParams.get("items"),products.slice(0,2).map(p => p.id).join(","));
  assert.deepEqual([...link.searchParams.keys()],["items"]);
  await button("Save comparison").click();
  await button("Replace Echo Training Tee").click();
  await page.locator(".gd-picker button").filter({hasText:"Radius"}).click();
  await button("Remove Radius Training Tee from comparison").click();
  await section.getByText("Open saved").click();
  await button("Quick add Echo Training Tee").click();
  await page.locator("dialog").getByRole("button",{name:/add to (bag|cart)/i}).first().click();
  await page.locator("dialog.quick-modal").waitFor({state:"hidden"});
  await section.getByText("Help Me Choose").click();
  await page.setViewportSize({width:390,height:844});
  await section.getByLabel("Maximum price").fill("799");
  await section.getByLabel("Material").fill("cotton");
  await button("Find my matches").click();
  await section.getByText("Recommended for you").waitFor();
  assert.equal(await page.locator(".gd-picks article").count(),3);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
  if (process.env.GD_SCREENSHOTS) {
    await page.getByText("Added to your bag.",{exact:true}).waitFor({state:"hidden"});
    await page.screenshot({path:process.env.GD_SCREENSHOTS + "/fixture-matches-390.png"});
    await page.evaluate(() => window.scrollTo({top:0,behavior:"instant"}));
    await page.screenshot({path:process.env.GD_SCREENSHOTS + "/fixture-guide-390.png"});
  }
  await page.locator(".gd-picks button").first().click();
  await section.getByText("Compare now (2)").click();
  await button("Quick add Echo Training Tee").waitFor();
  const beforeShared = catalogueReads;
  await page.goto(fixture.url + "/compare?items=" + products.map(p => p.id).join(","));
  await section.locator(".comparison-table").waitFor();
  assert.equal(await section.locator(".comparison-table thead th").count(),5);
  assert.equal(await button("Add product").count(),0);
  assert.equal(catalogueReads, beforeShared, "shared links only fetch selected product details");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
  await section.getByText("Back to my picks").click();
  await page.getByRole("heading",{name:"Compare products",exact:true}).waitFor();
  assert.equal(await section.locator(".comparison-table thead th").count(),3);
  assert.deepEqual(errors,[]);
  console.log("PASS 2–4 brand comparison, mobile overflow, differences, local snapshots, shared links, replace, remove, quick add, shopping guide");
} finally {
  await browser.close();
  await fixture.server.close();
}
