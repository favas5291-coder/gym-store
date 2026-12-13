import test from "node:test";
import assert from "node:assert/strict";
import { brandOffer } from "../src/utils/brandOffer.js";
import { getDiscountPercentage } from "../src/utils/productPricing.js";
const product = {
  offerUntil: 900,
  variantPrices: [
    {
      size: "L",
      customerUnitAmount: 179900,
      comparison: {
        reference: 219900,
        savings: 40000,
        expires: 800,
        percent: 99,
      },
    },
  ],
};
test("same selected variant, expiry, savings floor and mismatched cached price", () => {
  assert.equal(brandOffer(product, "L", null, 1799, 799).percent, 18);
  assert.equal(brandOffer(product, "S", null, 1799, 799), null);
  assert.equal(brandOffer(product, "L", null, 1699, 799), null);
  assert.equal(brandOffer(product, "L", null, 1799, 800), null);
  assert.equal(
    brandOffer({ ...product, offerUntil: 500 }, "L", null, 1799, 501),
    null,
  );
});
test("verified MRP badges floor savings in paise for each option and preserve manual percentage pricing", () => {
  const cap = { variantPrices: [
    { color: "Black", mrpUnitAmount: 99900, customerUnitAmount: 49900 },
    { color: "Red", mrpUnitAmount: 219900, customerUnitAmount: 179900 },
    { color: "Blue", mrpUnitAmount: 100000, customerUnitAmount: 80000 },
    { color: "Pink", customerUnitAmount: 49900 },
  ] };
  assert.equal(getDiscountPercentage(cap, "", "Black"), 50);
  assert.equal(getDiscountPercentage(cap, "", "Red"), 18);
  assert.equal(getDiscountPercentage(cap, "", "Blue"), 20);
  assert.equal(getDiscountPercentage(cap, "", "Pink"), 0);
  assert.equal(getDiscountPercentage({discount: 12.5}), 12.5);
});
