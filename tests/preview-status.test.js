import test from "node:test";
import assert from "node:assert/strict";
import { previewStatus } from "../src/utils/previewStatus.js";

const item = {
  catalogueOnly: true,
  stock: 0,
  previewStatus: {
    pending: "price",
    expires: Date.now() + 60000,
    options: [
      { color: "Black", size: "S", state: "sold" },
      { color: "Grey", size: "S", state: "available" },
      { color: "Grey", size: "M", state: "sold" },
      { color: "Red", size: "L", state: "unknown" },
    ],
  },
};
test("source availability is scoped to the selected option even when ordering is blocked", () => {
  assert.equal(previewStatus(item, "Grey").label, "Price verification in progress");
  assert.equal(previewStatus(item, "Grey").stock, "Some options in stock at the brand");
  assert.equal(previewStatus(item, "Grey", "S").stock, "In stock at the brand");
  assert.equal(previewStatus(item, "Grey", "M").sold, true);
  assert.equal(previewStatus(item, "Black").allSold, false);
  assert.equal(previewStatus(item, "Red").stock, "Checking brand availability");
});
test("unknown, expired and legacy stock stay distinct from a confirmed sellout", () => {
  const sold = { previewStatus:{ ...item.previewStatus, options:item.previewStatus.options.slice(0,1) } };
  assert.equal(previewStatus(sold).label, "Out of stock");
  assert.equal(previewStatus(sold, null, null, item.previewStatus.expires).allSold, false);
  assert.equal(previewStatus({stock:0}).label, "Verification in progress");
  assert.equal(previewStatus({previewStatus:{pending:"stock"}}).label, "Stock verification in progress");
});

test("deferred options have their own stock labels and are never marked as a sellout", () => {
  for (const [state, message] of [["preorder","Preorder only at the brand"],["backorder","On backorder at the brand"]]) {
    const pending = {previewStatus:{...item.previewStatus, options:[{state}]}};
    assert.equal(previewStatus(pending).stock, message);
    assert.equal(previewStatus(pending).allSold,false);
  }
});
