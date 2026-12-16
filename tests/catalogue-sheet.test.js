import {test} from "node:test";
import assert from "node:assert/strict";
import {fileProducts} from "../src/utils/catalogueSheet.js";
const origin="https://brand.example";
const headers=["Product","URL","Variant ID","Weight","Flavour","Pack","Price","MRP","SKU"];
const first=["Plain","/p","0004","100 g","Neutral","1",100,130,"0009"];
test("private catalogue groups options by URL, retains leading zeros and handles repeated rows",()=>{
 const result=fileProducts([headers,first,first,["Plain","/p","0005","200 g","Neutral","2",199,250,"0010"]],origin);
 assert.equal(result.length,1);
 assert.equal(result[0].variants.length,2);
 assert.equal(result[0].variants[0].sku,"0009");
 assert.equal(result[0].variants[1].pack,"2");
 assert.equal(result[0].variants[1].weight,"200 g");
 assert.equal(result[0].variants[1].mrp,"250");
});
test("reject conflicting identities, unrelated origin and missing options",()=>{
 for(const bad of [["Something else","/p","3"],["Plain","https://wrong.example/p","4"],["Plain","/new"]])
   assert.throws(()=>fileProducts([headers,first,bad],origin));
});
