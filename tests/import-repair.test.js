import test from "node:test";
import assert from "node:assert/strict";
import { getTotalStock, getVariantStock } from "../src/utils/cartUtils.js";
import { catalogueOffer } from "../src/utils/catalogueOffer.js";
test("status-only products expose one purchasable option without fabricating counted stock", () => {
  const p = {
    stock: 0,
    stockStatus: "in-stock",
    variants: { Grey: { S: 0, M: 0 } },
    sizes: ["S", "M"],
    colors: ["Grey"],
    availabilityOptions: [
      { size: "S", color: "Grey", available: false, remaining: 0 },
      { size: "M", color: "Grey", available: true, remaining: 1 },
    ],
    variantPrices: [
      { size: "S", color: "Grey", customerUnitAmount: 59900 },
      { size: "M", color: "Grey", customerUnitAmount: 69900 },
    ],
  };
  assert.equal(getTotalStock(p), 1);
  assert.equal(getVariantStock(p, "S", "Grey"), 0);
  assert.equal(getVariantStock(p, "M", "Grey"), 1);
  assert.equal(getVariantStock(p, "M", "Red"), 0);
  assert.equal(catalogueOffer(p).price, 699);
  p.availabilityOptions[1].remaining = 0;
  assert.equal(catalogueOffer(p).available, false);
  assert.equal(getTotalStock(p), 0);
});

test("status-only approvals work without a variant stock matrix and never use shared quantities", () => {
  const product = {
    stock: 42, sizes: ["S", "M", "L", "XL"], colors: ["Black", "Blue"],
    availabilityOptions: [
      { size: "S", color: "Black", available: false, remaining: 0 },
      { size: "M", color: "Black", available: true, remaining: 0 },
      { size: "L", color: "Black", available: true, remaining: 1 },
      { size: "XL", color: "Black", available: true, remaining: 1 },
    ],
  };
  assert.equal(getTotalStock(product), 2);
  assert.equal(getVariantStock(product, "L", "Black"), 1);
  assert.equal(getVariantStock(product, "M", "Black"), 0);
  assert.equal(getVariantStock(product, "L", "Blue"), 0);
  assert.equal(getTotalStock({...product, stockStatus:"out-of-stock"}), 0);
});
