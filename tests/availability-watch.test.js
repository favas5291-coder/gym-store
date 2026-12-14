import { test } from "node:test";
import assert from "node:assert/strict";
import { soldSizes, canAlert, validWatches, watchKey } from "../src/utils/availabilityWatch.js";

const selection = { id: "trackpants", color: "Black", size: "S", name: "Test item" };
const product = {
  id: selection.id, colors: ["Black", "Blue"], sizes: ["S","M","L","XL"],
  price: 899, stock: 5,
  variants: { Black: {S:0, M:0, L:2}, Blue: {S:3} },
};

test("an alert requires explicit sellout evidence for the selected colour and size", () => {
  assert.deepEqual(soldSizes(product, "Black"), ["S", "M"]);
  assert.deepEqual(soldSizes(product, "Red"), []);
  assert.deepEqual(soldSizes(product, "Blue"), []);
  const p = { ...product, catalogueOnly: true, previewStatus: { expires: 9, options: [
    { color:"Black", size:"S", state:"sold" },
    { color:"Black", size:"M", state:"unknown" },
    { color:"Black", size:"L", state:"available" },
    { color:"Black", size:"XL", state:"preorder" }
  ] }};
  assert.deepEqual(soldSizes(p, "Black", 8), ["S"]);
  assert.deepEqual(soldSizes(p, "Black", 9), []);
});

test("a recovery requires the exact variant and an orderable retail offer", () => {
  assert.equal(canAlert(selection, product), false);
  const restored = { ...product, variants: {Black:{S:1}} };
  assert.equal(canAlert(selection, restored), true);
  for (const hold of [
    {catalogueOnly:true}, {purchaseEligible:false}, {purchasable:false},
    {delivery:{available:false}}, {price:0}, {id:"other"}, {isActive:false},
    {colors:["Blue"]}, { sizes:["M"] }, { stockStatus:"out-of-stock" },
    {availabilityOptions:[{size:"S",color:"Black",available:true,remaining:0}]},
  ]) assert.equal(canAlert(selection, {...restored,...hold}), false);
  const limited = {...product, availabilityOptions:[
    {size:"S",color:"Black",available:true,remaining:1},
    {size:"M",color:"Black",available:false,remaining:0},
  ]};
  assert.deepEqual(soldSizes(limited, "Black"), ["M"]);
  assert.equal(canAlert(selection, limited), true);
});

test("watch identifiers are scoped to colour, size and product", () => {
  const rows = [selection, {...selection,size:"L"}, {...selection,color:"Blue"}];
  assert.equal(new Set(rows.map(watchKey)).size, 3);
  assert.deepEqual(validWatches([null, {}, ...rows, {...selection,id:"../private"}]), rows);
  assert.deepEqual(validWatches(null), []);
});
