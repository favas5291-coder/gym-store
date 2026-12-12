import test from "node:test";
import assert from "node:assert/strict";
import { suggestedPrice, editorSource } from "../src/utils/smartPrice.js";
import { draftFor, payloadFor } from "../src/utils/adminProductDraft.js";
test("the editor uses the original amount and never applies another discount", () => {
  for (const [amount, expected] of [
    [500, 599],
    [500.01, 699],
    [550, 699],
    [599, 699],
    [799, 899],
    [999, 1099],
    [1000, 1099],
    [1500, 1599],
  ]) {
    const source = editorSource(amount);
    assert.equal(source.price, String(expected));
    const data = payloadFor({ ...draftFor(), ...source });
    assert.equal(data.sourceSellingPrice, String(amount));
    assert.equal(data.discount, 0);
  }
  assert.equal(suggestedPrice("0.001"), null);
  assert.equal(suggestedPrice(550).extra, 5000);
  assert.equal(
    suggestedPrice(500, { priceMode: "percentage", markup: 10 }).total,
    55000,
  );
});
