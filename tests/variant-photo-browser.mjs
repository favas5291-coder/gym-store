import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import {
  startStorefrontFixture,
  mockStorefront,
} from "./storefront-fixture.mjs";

// The supplier omits numeric stock. Use approval-limited inventory, a
// colour-specific gallery and no size options, just like an imported cap.
process.env.VITE_API_URL = "http://127.0.0.1:4432/api";
const fixture = await startStorefrontFixture(4432);
const colors = ["Brown", "Black", "Off White"];
const images = ["/brown.jpg", "/black.jpg", "/black-back.jpg"];
const cap = {
  ...fixture.products[0],
  brand: "Fixture",
  name: "Fixture cap",
  colors,
  sizes: [],
  image: images[0],
  images,
  variants: Object.fromEntries(colors.map((color) => [color, { default: 0 }])),
  stock: 0,
  price: 499,
  discount: 0,
  variantPrices: colors.map((color) => ({
    color,
    size: "",
    customerUnitAmount: 49900,
  })),
  availabilityOptions: colors.map((color) => ({
    color,
    size: "",
    available: true,
    remaining: 1,
  })),
  colorImages: [
    { color: "Brown", images: images.slice(0, 1) },
    { color: "Black", images: images.slice(1) },
  ],
};

try {
  for (const [engine, executablePath] of [
    [chromium, process.env.GYMDROBE_CHROMIUM_PATH],
    [webkit, process.env.GYMDROBE_WEBKIT_PATH],
  ]) {
    const browser = await engine.launch({ executablePath });
    try {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      });
      await mockStorefront(context, [cap]);
      await context.route(/\/(brown|black|black-back)\.jpg/, (route) =>
        route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"/>',
        }),
      );
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      const photo = async (selector, source) => {
        const img = page.locator(selector).first();
        await img.waitFor();
        assert.equal(
          new URL(await img.getAttribute("src"), fixture.url).pathname,
          source,
        );
      };
      const catalogue = Array.from({ length: 90 }, (_, index) => {
        const id = String(index + 1).padStart(24, "0");
        return {
          ...cap,
          name: "Cap " + (index + 1),
          id,
          _id: id,
          brand: index % 2 ? "test" : "Test",
        };
      });
      const cursors = [];
      await context.route(
        (url) =>
          url.pathname === "/api/products" &&
          url.searchParams.get("brand") === "TEST",
        (route) => {
          const query = new URL(route.request().url()).searchParams;
          const cursor = Number(query.get("after") || 0);
          cursors.push(cursor);
          return route.fulfill({
            json: {
              success: true,
              view: "cards",
              total: catalogue.length,
              products: catalogue.slice(cursor, cursor + 12),
              nextCursor:
                cursor + 12 < catalogue.length ? String(cursor + 12) : null,
            },
          });
        },
      );
      await page.goto(fixture.url + "/shop?brand=TEST&page=8");
      await page.getByText("85–90 of 90", { exact: true }).waitFor();
      assert.equal(
        await page.locator(".shop-results .gm-product-card").count(),
        6,
      );
      assert.deepEqual(cursors, [0, 12, 24, 36, 48, 60, 72, 84]);
      await page.getByRole("button", { name: "Previous", exact: true }).click();
      await page.getByText("73–84 of 90", { exact: true }).waitFor();
      console.log(
        "PASS",
        engine.name(),
        "mixed-case 90 product brand page 8 and Previous",
      );
      await page.goto(fixture.url + "/shop?brand=FIXTURE");
      await page.getByRole("button", { name: "Quick add " + cap.name }).click();
      const modal = page.getByRole("dialog");
      await modal
        .getByRole("button", { name: "Colour Black", exact: true })
        .click();
      await photo(".quick-layout img", "/black.jpg");
      await modal
        .getByText("View full product details", { exact: true })
        .click();
      await page.waitForURL((u) => u.searchParams.get("colour") === "Black");
      await photo(".gallery .main-photo img", "/black.jpg");
      await page
        .getByRole("button", { name: "View Black photo 2", exact: true })
        .click();
      await page.waitForURL((u) => u.searchParams.get("photo") === "2");
      await photo(".gallery .main-photo img", "/black-back.jpg");
      await page
        .locator(".product-options button")
        .filter({ hasText: "Add to Cart" })
        .first()
        .click();
      await page.waitForFunction(() =>
        localStorage.getItem("gymdrobe-cart")?.includes("Black"),
      );
      await page.goto(fixture.url + "/cart");
      await photo(".cart-thumb img", "/black-back.jpg");
      const href = new URL(
        await page.locator("a.cart-thumb").first().getAttribute("href"),
        fixture.url,
      );
      assert.equal(href.searchParams.get("colour"), "Black");
      assert.equal(href.searchParams.get("photo"), "2");
      await page.locator(".cart-checkout").click();
      await photo(".gd-checkout-photo", "/black-back.jpg");
      await page.goto(href.href);
      await page.locator(".product-options .buy-now").first().click();
      await page.waitForURL((u) => u.searchParams.get("mode") === "buy-now");
      await photo(".gd-checkout-photo", "/black-back.jpg");
      console.log(
        "PASS",
        engine.name(),
        "Quick add → detail → second Black photo → bag → checkout and Buy Now",
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  await fixture.server.close();
}
