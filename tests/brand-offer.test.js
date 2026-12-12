import test from "node:test";
import assert from "node:assert/strict";
import { brandOffer } from "../src/utils/brandOffer.js";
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
