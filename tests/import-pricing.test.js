import test from "node:test";
import assert from "node:assert/strict";
import { amount, initialOption, previewPrice } from "../src/utils/importPricing.js";

test("supplier comparisons do not assert a verified MRP", () => {
  for (const [source, price, compareAt, discount] of [
    [1299,1399,1699,17], [1199,1299,1599,18], [1499,1599,1999,20], [1699,1799,2199,18],
  ]) {
    const view = previewPrice({ source, price, comparisonPrice:compareAt, comparisonBasis:"compare_at",
      mrp:null, verificationStatus:"missing", discount });
    assert.equal(view.percent, discount);
    assert.equal(view.basis,"Brand compare-at");
    assert.equal(view.mrp,"Missing");
    assert.equal(view.verified,false);
  }
});

test("official MRP comparisons require a matching, verified amount for that option", () => {
  const cap = { source:"349.00", price:499, mrp:999, verificationStatus:"verified",
    comparisonBasis:"mrp", comparisonPrice:999, discount:50 };
  assert.deepEqual(previewPrice(cap), { source:"₹349", quote:"₹499", mrp:"₹999", verified:true,
    basis:"Verified MRP", comparison:"₹999", percent:50 });
  for (const change of [{mrp:999.01}, {verificationStatus:"expired"}, {verificationStatus:"conflict"},
    {verificationStatus:"check failed"}, {comparisonPrice:0}, {comparisonBasis:"other"}, {price:null}, {discount:49}])
    assert.equal(previewPrice({...cap, ...change}).percent, null);
  for (const input of [null,undefined,"",0,false,-1,0.001,"349 INR",Infinity]) assert.equal(amount(input),"Unknown");
  assert.equal(amount("1099.25"),"₹1,099.25");
});

test("the lowest quote, matching SKU and selected size use their own option data", () => {
  const variants = [{price:1500,sku:"black-s",option:"Black S",key:"v_21004"},
    {price:"1099",sku:"blue-s",option:"Blue S",key:"v_21005"}, {price:null}];
  assert.deepEqual(initialOption(variants,""), {index:1,range:"From ₹1,099 to ₹1,500"});
  for (const term of [" BLACK-S ", "21004", "black s"]) assert.equal(initialOption(variants,term).index,0);
  assert.equal(initialOption([{sku:"blue-s-long"}, ...variants],"blue-s").index,2);
  assert.equal(initialOption(variants.slice(1),"").range,null);
  assert.equal(initialOption([],"").range,null);
});
