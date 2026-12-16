import test from "node:test";
import assert from "node:assert/strict";
import { catalogueResults, filterProducts } from "../src/utils/catalog.js";
import { searchCatalogue } from "../src/utils/smartSearch.js";
import { discoveryOffer } from "../src/utils/discovery.js";
import { comparisonOffer } from "../src/utils/comparison.js";
import { nextDetailCheck } from "../src/utils/productRefresh.js";

const shirt = {
  id: "tee", name: "Training T-shirt", category: "Compression T-shirt",
  price: 499, sizes: ["S", "M"], colors: ["Black", "Berry Blue"],
  variants: { Black: { S: 0, M: 2 }, "Berry Blue": { S: 1, M: 1 } },
  variantPrices: [
    { color: "Black", size: "S", customerUnitAmount: 39900 },
    { color: "Black", size: "M", customerUnitAmount: 49900 },
    { color: "Berry Blue", size: "S", customerUnitAmount: 79900 },
  ],
};
const cap = { id: "cap", name: "Cap", price: 599, stock: 1 };

test("results keep the single eligible colour, size and price through search and filters", () => {
  for (const query of ["size=S", "minPrice=700", "color=Berry+Blue&size=S", "search=training&size=S"]) {
    const { products, matchedOffers } = catalogueResults([shirt], "availability=in-stock&" + query);
    assert.deepEqual(products, [shirt]);
    const match = matchedOffers.get(shirt);
    assert.equal(match.size, "S");
    assert.equal(match.color, "Berry Blue");
    assert.equal(match.price, 799);
  }
  assert.deepEqual(filterProducts([shirt], "availability=in-stock&search=black&size=S"), []);
  assert.deepEqual(filterProducts([shirt], "availability=in-stock&search=training&size=S&maxPrice=700"), []);
  assert.deepEqual(filterProducts([shirt], "availability=in-stock&search=berry+blue&color=Black"), []);
  const missing = catalogueResults([shirt], "size=M&color=Berry+Blue").matchedOffers.get(shirt);
  assert.deepEqual(missing, { color: "Berry Blue", size: "M", price: null, available: false });
});

test("default browse puts eligible products first and explicit sorting still uses the matched price", () => {
  for (const hold of [{ catalogueOnly: true }, { purchasable: false }, { delivery: { available: false } },
    { purchaseEligible: false }, { variants: { Black: { M: 0 }, "Berry Blue": { M: 3 } } }]) {
    const held = { ...shirt, ...hold, isFeatured: true };
    assert.deepEqual(filterProducts([held, cap]), [cap, held]);
    assert.deepEqual(filterProducts([held, cap], "availability=in-stock"), [cap]);
    assert.equal(discoveryOffer(held, new URLSearchParams("need=starting-gym")), null);
  }
  const blue = { ...cap, colors: ["Berry Blue"] };
  assert.deepEqual(filterProducts([shirt, blue], "color=Berry+Blue&sort=price-low"), [blue, shirt]);
  assert.deepEqual(filterProducts([shirt, blue], "color=Berry+Blue&sort=price-high"), [shirt, blue]);
});

test("search availability uses the queried variant even when aggregate stock disagrees", () => {
  const held = { ...shirt, id: "held", stock: 99, delivery: { available: false } };
  const mismatched = { ...shirt, id: "other", stock: 100, variants: { Black: { M: 2 }, "Berry Blue": { S: 0 } } };
  assert.equal(comparisonOffer(held).stock, "Temporarily unavailable");
  assert.equal(comparisonOffer(shirt, {color:"Black", size:"S"}).stock, "Out of stock");
  const matches = searchCatalogue([held, mismatched, shirt], "berry blue size s").matches;
  assert.deepEqual(matches.map(row => [row.product.id, row.available]), [
    ["tee", true], ["held", false], ["other", false],
  ]);
});

test("visible preview rechecks before and at expiry, then throttles unchanged stale replies", () => {
  const expiry = 80000;
  assert.equal(nextDetailCheck(expiry, 0, 0), 50000);
  assert.equal(nextDetailCheck(expiry, 51000, 50000), expiry);
  assert.equal(nextDetailCheck(expiry, 81000, expiry), 140000);
  assert.equal(nextDetailCheck(expiry, 81000, expiry, true), 85000);
  assert.equal(nextDetailCheck(Infinity, 120000, expiry, true), 120000);
});
