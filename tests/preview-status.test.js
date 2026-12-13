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

test("display estimates follow option and expiry independently of availability", () => {
  const p = structuredClone(item);
  p.previewStatus.estimateUntil = Date.now() + 5000;
  p.previewStatus.options.forEach((o,i)=>o.estimatePaise=[69900,179900,199900,79900][i]);
  assert.equal(previewStatus(p,"Grey").label,"Estimated price from ₹1,799");
  assert.equal(previewStatus(p,"Grey","M").label,"Estimated price ₹1,999");
  assert.equal(previewStatus(p,"Grey","M").sold,true);
  assert.equal(previewStatus(p,"Grey","XL").estimate,null);
  assert.equal(previewStatus(p,"Grey","S",p.previewStatus.estimateUntil).estimate,null);
});

test("price filters include current estimates, missing prices always sort last", async () => {
  const { filterProducts } = await import("../src/utils/catalog.js");
  const p = structuredClone(item);
  p.previewStatus.estimateUntil = p.previewStatus.expires;
  for (const o of p.previewStatus.options) o.estimatePaise=69900;
  const final={price:799,stock:1};
  const rows=[item,final,p];
  assert.deepEqual(filterProducts(rows,"minPrice=599&maxPrice=700"),[p]);
  assert.deepEqual(filterProducts(rows,"sort=price-high"),[final,p,item]);
  assert.deepEqual(filterProducts(rows,"sort=price-low"),[p,final,item]);
});

test("sold-out preview renders its estimated price and keeps checkout unavailable", async () => {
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
    assert.match(html,/Estimated price ₹1,099/);
    assert.match(html,/Out of stock/);
    assert.doesNotMatch(html,/Add to cart|Buy now/i);
  } finally {
    await server.close();
  }
});
