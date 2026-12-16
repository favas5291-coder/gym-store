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

import {previewFile,readCatalogue,mappingFor,fields} from "../src/utils/catalogueSheet.js";

test("custom headers are reused only for the same layout and explicit supplement options stay distinct",async()=>{
 const csv = ["Article,Link,SKU,Flavour,Net weight,Net weight unit,Pack count,Stock,Nutrition per serving",
   "Formula,/powder,0001,Berry,500,g,2,,20g protein","Formula,/powder,0002,Vanilla,500,g,2,0,22g protein",
   "Formula,/powder,0003,Berry,750,g,1,7,21g protein","Formula,/powder,0003,Berry,750,g,1,7,21g protein",
   "Other,https://different.example/p,1234,Chocolate,1,kg,1,,",
   "Invalid,/bad,=formula(),Chocolate,1,kg,1,,","\n"].join("\n");
 const sheet=await readCatalogue(new File([csv],"catalogue.csv"));
 const columns=mappingFor(sheet);
 assert.throws(()=>previewFile(sheet.data,origin,columns),/Map both/);
 columns[0]="name";
 assert.equal(mappingFor(sheet,{columns,layout:sheet.layout}),columns);
 assert.equal(mappingFor(sheet,{columns,layout:"different"})[0],"");
 const result=previewFile(sheet.data,origin,columns);
 assert.equal(result.rows.length,1);
 assert.equal(result.choices,3);
 assert.equal(result.duplicates,1);
 assert.deepEqual(result.rejected.map(r=>r.row),[6,7]);
 assert.deepEqual(result.rows[0].variants.map(v=>[v.sku,v.stock,v.weight,v.weightUnit,v.pack,v.nutritionPerServing]),[
   ["0001",undefined,"500","g","2","20g protein"],["0002","0","500","g","2","22g protein"],["0003","7","750","g","1","21g protein"]]);
 assert.ok(mappingFor({data:[Object.values(fields)]}).every((k,i)=>k===Object.keys(fields)[i]));
});

test("quarantine conflicting rows, reject credential URLs and keep unrelated options",()=>{
 const result=previewFile([headers,first,[...first.slice(0,6),"102",130,"0009"],
   ["Other","/x?session=a","7"],["Formula","/p2","001"],
   ["Formula","/p2","002","2 kg","Berry",1,"USD 44"]],origin);
 assert.equal(result.rows.length,1);
 assert.equal(result.choices,1);
 assert.equal(result.rows[0].variants[0].id,"001");
 assert.deepEqual(result.rejected.map(r=>r.row),[2,3,4,6]);
 assert.throws(()=>previewFile([["Product","URL","SKU","SKU"]],origin),/each field once/);
});
