import test from "node:test";
import assert from "node:assert/strict";
import { guideResults } from "../src/utils/shoppingGuide.js";

const tee = { name: "Compression T-shirt", category: "Workout Clothes", id:"a",
  price:999, stock:3, colors:["Black","White"], sizes:["S","M"],
  variants: { Black: { S: 0, M: 1 }, White: { S: 1, M: 1 } } };

test("guide selects only an available matching size and respects strict ceilings", () => {
  const result = guideResults([tee], "Show me black compression tees size M under ₹1,000");
  assert.equal(result[0].href, "/product/a?colour=Black&size=M");
  assert.equal(guideResults([tee], "Black tee size S").length,0);
  assert.equal(guideResults([tee], "Black tee under 999").length,0);
  assert.equal(guideResults([tee], "Black tee up to 999").length,1);
  assert.equal(guideResults([{...tee, catalogueOnly:true}], "Black tee").length,0);
  assert.equal(guideResults([tee], "Show me bags").length,0);
});