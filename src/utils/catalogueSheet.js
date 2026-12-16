import Papa from "papaparse";
import { excelRows } from "./supplierSheet.js";
const asText = value => String(value ?? "").trim().replace(/^'/, "");
export function fileProducts([head, ...rows], origin) {
  const columns=head?.map(k=>asText(k).toLowerCase().replace(/[^a-z0-9]/g,"")) || [];
  const index=(...keys)=>columns.findIndex(k=>keys.includes(k));
  const products=new Map();
  for(const [i, row] of rows.entries()){
    const field=(...keys)=>asText(row[index(...keys)]);
    const name=field("product","name","productname","title"), path=field("url","producturl","link");
    if (!row.some(asText)) continue;
    let url;
    try { url = new URL(path,origin); } catch {}
    if(!path || !name || !url || url.origin!==origin || url.username || url.password)
      throw Error("Check the product name and official URL in row "+(i+2)+".");
    const id=field("productid","id");
    const record=products.get(url.href) || {name,id,url:url.href,brand:field("brand"),
      category:field("category"),currency:field("currency"),variants:[]};
    if(record.id!==id || record.name!==name) throw Error("Conflicting product identity in row "+(i+2)+".");
    const option={id:field("variantid"),sku:field("sku"),barcode:field("barcode","gtin","ean"),
      size:field("size"),color:field("colour","color"),flavour:field("flavour","flavor"),
      weight:field("weight"),pack:field("pack","packsize"),stock:field("stock","quantity"),
      sourcePrice:field("price","sellingprice","sourceprice"),regularPrice:field("compareatprice","regularprice"),
      mrp:field("mrp","maximumretailprice")};
    if(!Object.values(option).some(Boolean)) throw Error("Add a SKU, choice or price in row "+(i+2)+".");
    if(!record.variants.some(v=>JSON.stringify(v)===JSON.stringify(option))) record.variants.push(option);
    products.set(url.href,record);
  }
  if (!products.size || products.size>2000) throw Error("Use 1 to 2,000 products per file.");
  const result=Array.from(products.values());
  if(new Blob([JSON.stringify(result)]).size>950000) throw Error("Split these products into smaller files.");
  return result;
}
export async function catalogueFile(file,origin){
  if(file.size>5000000)throw Error("Use a file under 5 MB.");
  if(/\.xlsx$/i.test(file.name))return fileProducts(excelRows(new Uint8Array(await file.arrayBuffer())),origin);
  if(!/\.csv$/i.test(file.name))throw Error("Select a .csv or .xlsx file.");
  const parsed=Papa.parse(await file.text(), {skipEmptyLines:"greedy"});
  if(parsed.errors.length) throw Error("Check the delimiters and quotes in the CSV.");
  return fileProducts(parsed.data,origin);
}
