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
test("uncommitted prices and sourcing details stay private even on cached cards", () => {
  item.previewStatus.estimateUntil = item.previewStatus.expires;
  for (const o of item.previewStatus.options) o.estimatePaise=69900;
  for (const state of ["available","unknown","preorder","backorder"]) {
    const p={catalogueOnly:true,previewStatus:{...item.previewStatus,options:[{state,estimatePaise:69900}]}};
    assert.equal(previewStatus(p).label,"Currently unavailable");
    assert.equal(previewStatus(p).stock,"");
  }
  assert.equal(previewStatus(item,"Grey").label,"Currently unavailable");
  assert.equal(previewStatus(item,"Grey","M").label,"Out of stock");
  assert.equal(previewStatus(item,"Black",null,item.previewStatus.expires).label,"Currently unavailable");
});

test("price filters ignore cached estimates and sort unavailable items last", async () => {
  const { filterProducts } = await import("../src/utils/catalog.js");
  const final={price:799,stock:1};
  const rows=[item,final];
  assert.deepEqual(filterProducts(rows,"minPrice=599&maxPrice=700"),[]);
  for (const sort of ["price-high","price-low"]) assert.deepEqual(filterProducts(rows,"sort="+sort),[final,item]);
});

test("sold out cards never render a provisional amount", async () => {
  const { createServer } = await import("vite");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const server = await createServer({ configFile:false, appType:"custom",
    esbuild:{jsx:"automatic"}, server:{middlewareMode:true, ws:false, hmr:false, watch:null} });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/components/VerificationPanel.jsx");
    const until = Date.now()+60000;
    const product = { catalogueOnly:true, sizes:["S"], previewStatus:{
      pending:"price", expires:until, estimateUntil:until,
      options:[{size:"S",state:"sold",estimatePaise:109900}]
    }};
    const html=renderToStaticMarkup(createElement(Panel,{product}));
    assert.doesNotMatch(html,/₹|Estimated|verification in progress|at the brand/i);
    assert.match(html,/Out of stock/);
    assert.doesNotMatch(html,/Add to (bag|cart)|Buy now/i);
  } finally {
    await server.close();
  }
});

test("retail commitments survive purchase restrictions, respect expiry and never borrow discounts",async()=>{
  const p=structuredClone(item);
  const d=p.previewStatus;
  d.retailUntil=d.expires-100;
  d.options.forEach((o,i)=>Object.assign(o,{retailPaise:[69900,179900,199900,79900][i],referencePaise:219900,badge:true}));
  assert.equal(previewStatus(p,"Grey").label,"From ₹1,799");
  assert.equal(previewStatus(p,"Grey").deal,null);
  assert.equal(previewStatus(p,"Grey","S").deal.percent,18);
  assert.equal(previewStatus(p,"Grey","S").stock,"Ordering paused");
  assert.equal(previewStatus(p,"Grey","S").reported,true);
  assert.equal(previewStatus(p,"Grey","M").reported,false);
  assert.equal(previewStatus(p,"Grey","S",d.expires).reported,false);
  assert.equal(previewStatus(p,"Black").stock,"Out of stock");
  assert.equal(previewStatus(p,"Black").label,"₹699");
  assert.equal(previewStatus(p,"Black",null,d.retailUntil).price,null);
  assert.equal(previewStatus(p,"Pink").price,null);
  const { filterProducts } = await import("../src/utils/catalog.js");
  assert.deepEqual(filterProducts([item,p],"minPrice=600&maxPrice=700"),[p]);
  assert.deepEqual(filterProducts([item,p],"sort=price-high"),[p,item]);
});

test("purchase validation requires a positive price for the selected variant and respects explicit holds", async () => {
  const {purchaseState} = await import("../src/utils/productPurchase.js");
  const product = {
    id: "test-tank", isActive:true, price: 599, colors:["Red"], sizes:["S","M"],
    variants:{Red:{S:1, M:2}},
    variantPrices:[{color:"Red",size:"M",customerUnitAmount:59900}],
  };
  const selection = overrides => purchaseState({...product, ...overrides}, "M", "Red", 1);
  assert.ok(selection({}).canBuy);
  for (const hold of [{catalogueOnly:true}, {purchasable:false}, {purchaseEligible:false}]) {
    assert.equal(selection(hold).canBuy, false);
  }
  assert.equal(purchaseState(product, "S", "Red", 1).canBuy, false);
  assert.equal(selection({variantPrices:[{size:"M",color:"Red",customerUnitAmount:0}]}).canBuy, false);
});
