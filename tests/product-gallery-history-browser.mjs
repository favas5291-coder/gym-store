import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { startStorefrontFixture, mockStorefront } from "./storefront-fixture.mjs";

process.env.VITE_API_URL = "http://127.0.0.1:4276/api";
const fixture = await startStorefrontFixture(4276);
const [first, ...others] = fixture.products;
const product = {...first, colorImages: first.colorImages.map(group =>
  ({...group, images: first.images.slice(0, 2)}))};
let failures = 0;
try {
  for (const [engine, executablePath] of [[chromium, process.env.GYMDROBE_CHROMIUM_PATH], [webkit, process.env.GYMDROBE_WEBKIT_PATH]]) {
    const browser = await engine.launch({executablePath});
    try {
      for (const entry of ["shop", "direct"]) {
        const context = await browser.newContext({viewport:{width:390,height:844}});
        await mockStorefront(context, [product, ...others]);
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        await page.goto(fixture.url + "/shop");
        const card = page.locator(`.product-grid .gm-product-card[data-product-id="${first.id}"]`);
        await card.waitFor();
        if (entry === "direct") await page.goto(fixture.url + "/product/" + first.id);
        else await card.locator('a[href*="/product/"]').first().click();
        await page.waitForURL(url => url.pathname.startsWith("/product/"));
        const colour = page.getByRole("button", {name:"Colour White", exact:true}).first();
        const size = page.getByRole("button", {name:"Size L", exact:true}).first();
        const photo = page.getByRole("button", {name:"View White photo 2", exact:true});
        await colour.click();
        await size.click();
        await photo.waitFor();
        // Send the next size change before React Router renders the photo change.
        await page.evaluate(() => {
          document.querySelector('button[aria-label="View White photo 2"]').click();
          document.querySelector('button[aria-label="Size M"]').click();
        });
        await page.waitForURL(url => url.searchParams.get("size") === "M" && url.searchParams.get("photo") === "2");
        await size.click();
        const image = page.locator(".gallery .main-photo img");
        await page.waitForFunction(() => document.querySelector('button[aria-label="View White photo 2"]')?.getAttribute("aria-pressed") === "true");
        const selected = await image.getAttribute("src");
        async function verify(label) {
          await photo.waitFor();
          assert.equal(await colour.getAttribute("aria-pressed"), "true", label + " colour");
          assert.equal(await size.getAttribute("aria-pressed"), "true", label + " size");
          await page.waitForFunction(() => document.querySelector('button[aria-label="View White photo 2"]')?.getAttribute("aria-pressed") === "true", undefined, {timeout:3000});
          assert.equal(await photo.getAttribute("aria-pressed"), "true", label + " photo");
          assert.equal(await image.getAttribute("src"), selected, label + " source");
        }
        await verify("initial");
        await page.getByText("Shipping charges & return policy",{exact:true}).click();
        await page.locator('a[href^="/help?product="]').first().click();
        await page.waitForURL(url => url.pathname === "/help");
        await page.getByRole("heading", {name:"How can we help?"}).waitFor();
        await page.goBack();
        await verify("Back from help");
        await page.goBack();
        await page.waitForURL(url => url.pathname === "/shop");
        await card.waitFor();
        await page.goForward();
        await verify("Forward from Shop");
        await page.reload();
        await verify("reload");
        await context.close();
        console.log("PASS", engine.name(), entry, "selected colour, size and gallery photo on Back, Forward and refresh");
      }
    } catch (error) {
      failures++;
      console.error("FAIL", engine.name(), error.message);
    } finally { await browser.close(); }
  }
} finally { await fixture.server.close(); }
assert.equal(failures, 0);
