import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { startStorefrontFixture, mockStorefront } from "./storefront-fixture.mjs";
import { chromium } from "playwright";

const output = path.resolve(process.env.STOREFRONT_ARTIFACTS || "test-results/storefront");
await fs.mkdir(output, {recursive:true});
const f = await startStorefrontFixture(Number(process.env.STOREFRONT_TEST_PORT || 4595));
const browser = await chromium.launch({ executablePath:process.env.GYMDROBE_CHROMIUM_PATH, args:["--no-sandbox","--disable-dev-shm-usage"] });
const brands = ["COITONIC","ADIDAS","CULT","DYMATIZE","FUAARK","MUSCLEBLAZE","OPTIMUM NUTRITION"].map((name,i) =>
  ({name,key:name.toLowerCase(),reviews:i,count:12,available:i,since:i+1,logoPath:i ? "" : "/brands/coitonic/logo/"+"b".repeat(24)}));
const testLogo = process.env.APPROVED_LOGO_FIXTURE;
try {
  for (const width of [390, 320, 1440]) {
    const context = await browser.newContext({ viewport: { width, height:900 }, reducedMotion:"reduce" });
    await mockStorefront(context, f.products);
    await context.addInitScript(() => localStorage.setItem("gymdrobe.web-opening.seen.v1","1"));
    await context.route("**/api/brands?directory=1", route => route.fulfill({json:{success:true,brands}}));
    await context.route("**/api/brands/*/logo/*", route => route.fulfill({headers:{"Access-Control-Allow-Origin":"*"},
      ...(testLogo ? {path:testLogo,contentType:"image/webp"} : {
        contentType:"image/svg+xml", body:'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><path fill="white" d="M0 0h100v20H0z"/></svg>'})}));
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror",error => errors.push(error.message));
    await page.goto(f.url + "/");
    await page.locator(".gs-search").waitFor({state:"attached"});
    const toggle = page.getByRole("button", {name:"Open search"});
    if (await toggle.isVisible()) await toggle.click();
    else await page.getByRole("combobox",{name:"Search products"}).click();
    const search = page.locator(".gs-search");
    await search.locator('[data-backdrop="dark"]').waitFor();
    assert.equal(await search.locator(".gd-brand-pill").count(),6);
    assert.equal(await search.locator('[data-backdrop="dark"] img').evaluate(img=>getComputedStyle(img).backgroundColor),"rgba(0, 0, 0, 0)");
    for (const el of await search.locator(".gs-strip").all()) {
      assert.ok(await el.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    }
    await page.screenshot({path:path.join(output,"fixture-discovery-"+width+".png")});
    await search.getByRole("link",{name:"View all", exact:true}).click();
    await page.waitForURL("**/brands");
    const directory = page.locator(".brand-directory");
    await directory.locator('[data-backdrop="dark"]').waitFor();
    await page.screenshot({path:path.join(output,"fixture-brands-"+width+".png")});
    assert.equal(await directory.locator("li").count(),brands.length);
    await directory.getByRole("button",{name:"Popular"}).click();
    assert.equal(await directory.locator("li strong").first().innerText(),"OPTIMUM NUTRITION");
    await directory.getByRole("button",{name:"All brands"}).click();
    await directory.getByRole("button",{name:"C",exact:true}).click();
    assert.equal(await directory.locator("li").count(),2);
    await directory.getByRole("searchbox").fill("coit");
    await directory.getByRole("link",{name:/COITONIC/}).click();
    await page.waitForURL(url => url.pathname === "/shop" && url.searchParams.get("brand") === "COITONIC");
    assert.deepEqual(errors, []);
    await context.close();
    console.log("PASS",width);
  }
} finally { await browser.close(); await f.server.close(); }
