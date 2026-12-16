import assert from "node:assert/strict";
import test from "node:test";
import { acceptPage, distinctCards, emptyPage, feedWindow } from "../src/utils/productPages.js";
import { publicProductRoute, continuationPath, listingPageLink } from "../src/utils/publicProductRoute.js";

const normalize = product => ({...product, isActive: product.isActive !== false});
const products = (start, count = 12) => Array.from({length:count}, (_,i) => ({id:String(start+i)}));
const read = (entry, data) => acceptPage(entry, {view:"cards", ...data}, false, normalize);

test("numbered links use a single offset read then a cursor without a page parameter", () => {
  const key = publicProductRoute("/shop", "?brand=Test&page=3", {});
  const entry = emptyPage();
  assert.equal(continuationPath(key, entry), key);
  read(entry, {offset:24, products:products(24), nextCursor:"rank:36", total:47});
  assert.equal(entry.finished, false);
  assert.equal(continuationPath(key,entry), "/products?view=cards&limit=12&brand=Test&after=rank%3A36");
  read(entry, {products:products(36,11), nextCursor:null, total:47});
  assert.equal(entry.offset,24);
  assert.equal(entry.consumed,47);
  assert.equal(entry.finished,true);
  assert.deepEqual(entry.rows.map(row => row.id),products(24,23).map(row => row.id));
});

test("offset-only continuation handles a short final page without loops", () => {
  const key = "/products?view=cards&limit=12";
  const entry = emptyPage();
  for (let i=0; i<5; i++) {
    assert.equal(continuationPath(key,entry), key+(i?"&page="+(i+1):""));
    read(entry, {offset:i*12, total:50, products:products(i*12,i===4?2:12), nextCursor:null});
    assert.equal(entry.finished, i===4);
  }
  assert.equal(entry.rows.length,50);
});

test("a duplicate inside or across batches is removed without merging distinct colour cards", () => {
  const blue = {id:"a",selectedColor:"Blue"};
  const grey = {id:"a",selectedColor:"Grey"};
  const entry = emptyPage();
  read(entry, {products:[blue,blue], nextCursor:"one"});
  read(entry, {products:[blue,grey], nextCursor:"two"});
  assert.deepEqual(entry.rows.map(row => row.selectedColor),["Blue","Grey"]);
  assert.deepEqual(distinctCards([blue,blue,grey]), [blue,grey]);
  assert.throws(() => read(entry, {products:products(5),nextCursor:"one"}), /changed/);
  assert.throws(() => read(entry, {products:[blue],nextCursor:"three"}), /repeated/);
  assert.throws(() => read(entry, {products:[],nextCursor:"three"}), /changed/);
  assert.equal(entry.cursor,"two");
  assert.equal(entry.rows.length,2);
  read(entry, {products:[{id:"b"}],nextCursor:null});
  assert.equal(entry.finished,true);
});

test("a ten-thousand item cursor list keeps the rendered window bounded in both directions", () => {
  const entry = emptyPage();
  const heights = [];
  const total = 10000;
  for (let start=0; start<total; start+=12) {
    const count = Math.min(12,total-start);
    read(entry, {products:products(start,count), total, nextCursor:start+count<total?String(start+count):null});
    heights.push(100 + start % 11);
    assert.equal(entry.finished,start+count===total);
  }
  assert.equal(entry.rows.length,total);
  assert.equal(entry.ids.size,total);
  for (const position of [0,1,25,833,742,62,0]) {
    const { first,end,before,after } = feedWindow(heights.length,position,heights);
    assert.ok(first<=position && position<end);
    assert.equal(end-first,5);
    assert.equal(before+after+heights.slice(first,end).reduce((a,b)=>a+b,0), heights.reduce((a,b)=>a+b,0));
  }
});

test("crawlable page links retain local filters, category and explicit order", () => {
  const params = new URLSearchParams("search=tank&size=M&sort=price-high&page=3");
  const next = listingPageLink("/shop", params, 4);
  assert.equal(next, "/shop?search=tank&size=M&sort=price-high&page=4");
  assert.equal(publicProductRoute("/shop","?"+next.split("?")[1],{}), "/products");
  assert.equal(listingPageLink("/shop",params,1),"/shop?search=tank&size=M&sort=price-high");
  assert.equal(params.get("page"),"3");
});
