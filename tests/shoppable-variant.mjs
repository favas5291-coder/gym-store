import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.SHOPPABLE_ORIGIN;
assert.equal(new URL(origin).hostname, "127.0.0.1", "Use the local catalogue fixture");
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true,
  });
  const id = "6ad2351ed8f991271e3d1a8b";
  await page.route("**/api/products**", async route => {
    const response = await route.fetch();
    const body = await response.json();
    for (const product of body.products || (body.product ? [body.product] : [])) {
      if (product.id !== id) continue;
      Object.assign(product, {
        colors: ["BLACK", "RED"], sizes: ["S", "M"], stock: 5,
        variants: { BLACK: { S: 0, M: 2 }, RED: { S: 3 } },
        variantPrices: [
          { color: "BLACK", size: "S", customerUnitAmount: 49900 },
          { color: "BLACK", size: "M", customerUnitAmount: 89900 },
          { color: "RED", size: "S", customerUnitAmount: 59900 },
        ],
      });
    }
    await route.fulfill({ response, json: body });
  });

  await page.goto(origin + "/shop?search=black+gym+tee+under+999");
  const card = page.locator('[data-product-id="' + id + '"]');
  const price = card.locator(".gm-product-price strong");
  const link = card.locator("a.gm-product-image");
  const red = card.getByRole("button", { name: /Preview RED /i });
  await card.waitFor();
  assert.equal(await price.innerText(), "₹899.00");
  assert.equal(new URL(await link.getAttribute("href"), origin).search, "?colour=BLACK&size=M");

  await red.click();
  assert.equal(await price.innerText(), "₹599.00");
  assert.equal(new URL(await link.getAttribute("href"), origin).search, "?colour=RED&size=S");
  await link.tap();
  await page.getByRole("heading", { level: 1, name: "Compression Half Sleeves T-shirt", exact: true }).waitFor();
  await page.goBack();
  await card.waitFor();
  assert.equal(new URL(page.url()).searchParams.get("search"), "black gym tee under 999");
  assert.equal(await price.innerText(), "₹599.00");
  assert.equal(await red.getAttribute("aria-pressed"), "true");
  console.log("PASS priced, available variant survives colour preview, detail navigation and Back");
} finally {
  await browser.close();
}
