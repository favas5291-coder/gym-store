import test from "node:test";
import assert from "node:assert/strict";
import { brandBackdrop, brandFilterPath, directoryRows } from "../src/utils/brandIdentity.js";
import { discoveryNeeds, discoveryOffer } from "../src/utils/discovery.js";

test("transparent white and dark artwork stay legible, unreadable assets use the complete name", () => {
  assert.equal(brandBackdrop([255,255,255,255,0,0,0,0]),"dark");
  assert.equal(brandBackdrop([12,8,18,255,0,0,0,0]),"light");
  assert.equal(brandBackdrop([255,255,255,255,240,241,239,255]),"text");
  assert.equal(brandBackdrop([255,255,255,0]),"text");
});
test("directory uses true initials, order, brand and literal comma filters", () => {
  const rows = [{name:"CULT",reviews:1,since:1},{name:"COITONIC",reviews:2,since:2},{name:"1 Fit"}];
  assert.deepEqual(directoryRows(rows, "oni", "C"),[rows[1]]);
  assert.deepEqual(directoryRows(rows, "", "#"),[rows[2]]);
  assert.deepEqual(directoryRows(rows, "", "", "recent"),[rows[1],rows[0]]);
  assert.deepEqual(directoryRows(rows, "", "", "popular"),[rows[1],rows[0]]);
  assert.equal(brandFilterPath("A, B"),"/shop?brandKey=a%2C%20b");
});
test("all need destinations match relevant purchasable items", () => {
  const examples = ["Joggers","BAG","Tumbler","Creatine","Running shoes","Leggings","Yoga mat","Foam roller","Sports bra","Wrist wraps"];
  assert.equal(discoveryNeeds.length, examples.length);
  discoveryNeeds.forEach(({id},index) => {
    const product = {category:examples[index], gender:"Women", isActive:true, price:599, stock:3};
    const params = new URLSearchParams({need:id});
    assert.ok(discoveryOffer(product,params),id);
    assert.equal(discoveryOffer({...product,category:"Perfume"},params),null);
  });
});
