import test from "node:test";
import assert from "node:assert/strict";
import { sold, inventoryPhoto } from "../src/pages/inventoryDisplay.js";
test("quantity unknown never labels an available variant sold out in admin or CSV", () => {
  assert.equal(
    sold({
      inventory: {
        options: [
          { size: "M", count: null, available: true },
          { size: "S", count: null },
          { size: "L", count: 0 },
        ],
      },
    }),
    "L",
  );
});
test("draft photos use the verified storefront or Shopify CDN", () => {
  const photo = (url) =>
    inventoryPhoto(
      { source: { images: [url] } },
      { origin: "https://coitonic.com" },
    );
  assert.equal(
    photo("https://cdn.shopify.com/a.jpg"),
    "https://cdn.shopify.com/a.jpg",
  );
  assert.equal(photo("https://other.example/a"), "");
  assert.equal(photo("javascript:alert(1)"), "");
});

import { dailyRows } from "../src/pages/inventoryDisplay.js";
test("daily report shows zeroes, distinguishes missing counts and excludes confidential fields", () => {
  const rows = dailyRows({ brands: 0, attention: 89, products: 10000, supplier: "secret" });
  assert.equal(rows[0].value, "0");
  assert.equal(rows[1].value, "10,000");
  assert.equal(rows[2].value, "—");
  assert.equal(rows.at(-1).value, "89");
  assert.doesNotMatch(JSON.stringify(rows), /secret/);
});
