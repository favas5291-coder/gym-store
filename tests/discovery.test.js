import test from "node:test";
import assert from "node:assert/strict";
import { discoveryConstraints, discoveryOffer, refinementChoices } from "../src/utils/discovery.js";
import { searchCatalogue } from "../src/utils/smartSearch.js";

const shirt = { id:"tee", category:"Compression T-shirt", name:"Compression gym tee", price:499,
  sizes:["S","M","L"], colors:["Black","Red"], variants:{Black:{S:0,M:2,L:1},Red:{S:4}},
  variantPrices:[
    {size:"S",color:"Black",customerUnitAmount:49900},{size:"M",color:"Black",customerUnitAmount:119900},
    {size:"L",color:"Black",customerUnitAmount:100000},{size:"S",color:"Red",customerUnitAmount:99900},
  ] };
test("the under-1000 refinement needs one available variant strictly below its ceiling", () => {
  const params = new URLSearchParams("need=starting-gym&refine=under-1000");
  assert.deepEqual(discoveryOffer(shirt, params), {available:true,price:999,color:"Red",size:"S"});
  params.set("color","Black");
  assert.equal(discoveryOffer(shirt, params), null);
  assert.deepEqual(searchCatalogue([shirt],"black gym tee",{constraints:discoveryConstraints(params)}).products,[]);
  params.set("size","S");params.delete("color");
  assert.equal(discoveryOffer(shirt,params).color,"Red");
});
test("refinement chips use the actual category, stock and product attributes", () => {
  const bag = {name:"25L Gym Duffel Bag",category:"BAG",stock:2,price:649};
  const rows=[shirt,bag];
  assert.deepEqual(refinementChoices(rows,new URLSearchParams("category=BAG")).map(r=>r.id),["under-1000","duffel"]);
  assert.equal(discoveryOffer(bag,new URLSearchParams("refine=shoe-compartment")),null);
  assert.equal(discoveryOffer(bag,new URLSearchParams("workout=running")),null);
  assert.equal(discoveryOffer({...bag,stock:0},new URLSearchParams("need=carry-gear")),null);
});
