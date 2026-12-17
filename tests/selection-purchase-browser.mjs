import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { mockStorefront, startStorefrontFixture } from "./storefront-fixture.mjs";

// The brand reports availability per selection without a counted stock matrix.
process.env.VITE_API_URL = "http://127.0.0.1:4471/api";
const fixture = await startStorefrontFixture(4471);
let browser;
try {
  const engine = process.env.GYMDROBE_PARTNER_BROWSER === "webkit" ? webkit : chromium;
  browser = await engine.launch({
    executablePath: engine === webkit ? process.env.GYMDROBE_WEBKIT_PATH : process.env.GYMDROBE_CHROMIUM_PATH,
  });
  const colors = ["Black", "Blue", "White"];
  const sizes = ["S", "M", "L", "XL"];
  const availabilityOptions = colors.flatMap(color => sizes.map(size => {
    const available = size === "L" || size === "XL";
    return { color, size, available, remaining: available ? 1 : 0 };
  }));
  const product = {
    ...fixture.products[0], name: "Test trackpants", price: 899, stock: 0, discount: 0,
    colors, sizes, availabilityOptions, variants: {}, stockStatus: "in-stock",
    variantPrices: availabilityOptions
      .filter(row => !row.available || row.color === "Black" || (row.color === "Blue" && row.size === "XL"))
      .map(({color, size}) => ({ color, size, customerUnitAmount: size === "XL" ? 99900 : 89900 })),
  };
  for (const width of [320, 390, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      isMobile: width < 700, hasTouch: width < 700, reducedMotion:"reduce",
    });
    await mockStorefront(context, [product]);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.setDefaultTimeout(5500);
    page.setDefaultNavigationTimeout(30000);
    await page.goto(fixture.url + "/product/" + product.id + "?colour=Black");
    const panel = page.locator(".product-options");
    const button = name => panel.getByRole("button",{name,exact:true});
    const add = button("Add to Bag");
    const buy = button("Buy Now");
    await add.waitFor();
    await panel.locator(".sizes").scrollIntoViewIfNeeded();
    assert.ok(await button("Size S, unavailable for this selection").isDisabled());
    assert.ok(await button("Size M, unavailable for this selection").isDisabled());
    assert.ok(await button("Size XL").isEnabled());
    for (const action of [add, buy]) {
      const box = await action.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1 && box.height >= 44);
      await action.click();
      assert.ok(await button("Size L").evaluate(el => el === document.activeElement));
      assert.equal(await panel.locator(".sizes [aria-pressed=true]").count(),0);
    }
    await button("Size L").click();
    if (process.env.PDP_EVIDENCE) await page.screenshot({ path:process.env.PDP_EVIDENCE + "/selection-" + width + ".png" });
    await button("Colour Blue").click();
    assert.equal(await panel.locator(".sizes [aria-pressed=true]").count(), 0);
    assert.ok(await button("Size L, unavailable for this selection").isDisabled());
    assert.match(await panel.locator(".detail-price").innerText(),/₹999/);
    // Raw supplier availability without approved selling prices is not orderable.
    await button("Colour White, unavailable").click();
    assert.ok(await buy.isDisabled());
    assert.doesNotMatch(await panel.locator(".detail-price").innerText(),/₹/);
    const sameSize = button("Choose L in Black · ₹899.00");
    assert.equal(await panel.locator(".sizes [aria-pressed=true]").count(), 0);
    await sameSize.click();
    assert.equal(await button("Size L").getAttribute("aria-pressed"), "true");
    assert.ok(await buy.isEnabled());
    await page.waitForURL(url => url.searchParams.get("size") === "L" && url.searchParams.get("colour") === "Black");
    await page.goto(fixture.url + "/product/" + product.id + "?colour=White");
    await button("See available options in Black").click();
    assert.equal(await button("Colour Black").getAttribute("aria-pressed"), "true");
    assert.equal(await panel.locator(".sizes [aria-pressed=true]").count(), 0);
    await button("Size L").click();
    await add.click();
    await page.getByText("✓ Added to your bag").waitFor();
    await buy.click();
    await page.waitForURL("**/checkout?mode=buy-now");
    await page.getByText("Enter your delivery pincode to see shipping and your order total.").waitFor();
    assert.equal(await page.getByText(/Wait for the latest product information/).count(), 0);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log("Passed approved status-only purchase, size prompts and price holds at width",width);
  }
} finally {
  await browser?.close();
  await fixture.server.close();
}
