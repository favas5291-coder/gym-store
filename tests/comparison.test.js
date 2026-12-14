import test from "node:test";
import assert from "node:assert/strict";
import { comparisonOffer, comparisonRows, recommend, shortlist } from "../src/utils/comparison.js";

const tee = {
  id: "p1", name: "Training T-shirt", brand: "Blue Hills", category: "Apparel",
  material: "Cotton blend", specifications: { Fit: "Relaxed", Pockets: "Zip pocket" },
  colors: ["Blue", "Black"], sizes: ["M", "L"], price: 999,
  variants: { Blue: { M: 0, L: 2 }, Black: { M: 1, L: 0 } },
  variantPrices: [
    {color: "Blue", size: "M", customerUnitAmount: 50000},
    {color: "Blue", size: "L", customerUnitAmount: 89900},
    {color: "Black", size: "M", customerUnitAmount: 79900, mrpUnitAmount: 99900},
  ],
};
test("comparison links accept up to four distinct public identifiers", () => {
  assert.deepEqual(shortlist(["a","a","b","../","https://a.com","c","d","e"]), ["a","b","c","d"]);
  assert.deepEqual(shortlist("a"), []);
});
test("choose the lowest in-stock combination and respect purchase restrictions", () => {
  const offer = comparisonOffer(tee);
  assert.equal(offer.price, 799);
  assert.equal(offer.discount, 20);
  assert.equal(offer.selectedSize, "M");
  assert.equal(offer.selectedColor, "Black");
  for (const override of [{delivery:{available:false}},{purchasable:false},{purchaseEligible:false}]) {
    assert.equal(comparisonOffer({...tee,...override}).available, false);
    assert.deepEqual(recommend([{...tee,...override}], {}), []);
  }
  const preview = {...tee,catalogueOnly:true,previewStatus:{
    retailUntil:20, expires:30, options:[{color:"Black",size:"M",retailPaise:79900,state:"available"}],
  }};
  assert.equal(comparisonOffer(preview,{},15).available,false);
  assert.equal(comparisonOffer(preview,{},15).label,"₹799");
  assert.equal(comparisonOffer(preview,{},22).price,null);
  assert.deepEqual(recommend([preview],{}),[]);
});
test("cross-brand rows include factual category attributes, separate sources and real differences", () => {
  const products = [tee,{...tee,id:"p2",brand:"River",specifications:{"Serving size":"20 g", Ingredients:"Pea protein"}, reviews:[{name:"Trish",rating:3,comment:"Useful"}]}];
  const rows = comparisonRows(products,products.map(p=>comparisonOffer(p)),{p2:{source:"River",rating:4.5,count:12}});
  const row = key => rows.find(item => item.key === key);
  assert.equal(row("brand").different,true);
  assert.equal(row("material").different,false);
  assert.deepEqual(row("serving size").values,["","20 g"]);
  assert.deepEqual(row("ingredients").values,["","Pea protein"]);
  assert.equal(row("brand reviews").values[1],"4.5 ★ · 12 via River");
  assert.equal(row("gymdrobe reviews").values[1],"3 ★ · 1 review");
});
test("never combine price or availability from different variants, or invent a match", () => {
  const prefs = {activity:"Gym training",color:"Black",size:"M",budget:800,brand:"Blue Hills",
    fit:"relaxed",material:"cotton",features:"zip pocket"};
  assert.equal(recommend([tee],prefs)[0].offer.price,799);
  for (const override of [{color:"Blue"}, {size:"L"}, {budget:798}, {brand:"River"}, {fit:"slim"},
    {material:"silk"},{features:"mesh"},{activity:"Running"},{reviewed:"on"}]) {
    assert.deepEqual(recommend([tee],{...prefs,...override}),[]);
  }
});
test("verified feedback ignores unverified reviews",()=>{
  const review = {name:"Fran",comment:"Review",rating:5};
  const low = {...tee,reviews:[review,review,{...review,verified:true,rating:3}]};
  const high = {...tee,id:"p2",reviews:[{...review,verified:true,rating:4}]};
  assert.deepEqual(recommend([low,high],{reviewed:"on"}).map(row=>row.product.id),["p2"]);
});
