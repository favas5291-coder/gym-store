import Papa from "papaparse";
import { excelRows } from "./supplierSheet.js";

const text = value => String(value ?? "").trim().replace(/^'/, "");
const key = value => text(value).toLowerCase().replace(/[^a-z0-9]/g,"");
export const fields = {
  name:"Product", url:"URL", productId:"Product ID", variantId:"Variant ID", sku:"SKU", barcode:"Barcode",
  brand:"Brand", category:"Category", optionUrl:"Variant URL", color:"Colour", size:"Size",
  flavour:"Flavour", weight:"Net weight", weightUnit:"Net weight unit", shippingWeight:"Shipping weight",
  pack:"Pack count", currency:"Currency", sourcePrice:"Price", regularPrice:"Comparison price", mrp:"MRP", stock:"Stock",
  servingSize:"Serving size", servings:"Servings per pack", nutritionPerServing:"Nutrition per serving",
  nutritionPer100g:"Nutrition per 100 g", ingredients:"Ingredients", allergens:"Allergens", warnings:"Warnings",
  usage:"Usage", storage:"Storage", manufacturer:"Manufacturer", importer:"Importer", material:"Material",
  fit:"Fit", dimensions:"Dimensions", care:"Care", sizeGuide:"Size guide", warranty:"Warranty", returnPolicy:"Return policy",
};
const aliases = new Map(Object.entries(fields).flatMap(([id,label])=>[[key(label),id],[key(id),id]]));
for (const [id,values] of Object.entries({
  name:["productname","title"], url:["producturl","link"], productId:["id"], barcode:["gtin","ean"],
  flavour:["flavor"], pack:["packsize"], sourcePrice:["sellingprice","priceinr"], regularPrice:["compareatprice"],
  mrp:["maximumretailprice","mrpinr"], stock:["quantity"], weightUnit:["weightunit"],
})) for (const value of values) aliases.set(value,id);

export function mappingFor({layout,data},saved) {
  if (layout && layout===saved?.layout && saved.columns?.length===data[0].length &&
      saved.columns.every(k=>!k || Object.hasOwn(fields,k))) return saved.columns;
  return Array.from(data[0],value=>aliases.get(key(value)) || "");
}

export async function readCatalogue(file){
  if(file.size>5000000) throw Error("Use a file under 5 MB.");
  let data;
  if(/\.xlsx$/i.test(file.name)) data=excelRows(new Uint8Array(await file.arrayBuffer()));
  else if(/\.csv$/i.test(file.name)) {
    const parsed=Papa.parse(await file.text(),{preview:10002});
    if(parsed.errors.length) throw Error("Check the delimiters and quotes in the CSV.");
    data=parsed.data;
  } else throw Error("Select a .csv or .xlsx file.");
  if (!data[0]?.some(text) || data[0].length>100) throw Error("Use a header row with up to 100 columns.");
  if (data.at(-1)?.length===1 && !text(data.at(-1)[0])) data.pop();
  if (data.length>10001) throw Error("Split your file into batches of 10,000 rows or fewer.");
  const labels=Array.from(data[0],cell=>text(cell).toLowerCase());
  if (!globalThis.crypto?.subtle) return {data};
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(labels)));
  return {data,layout:Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("")};
}

export const reasons = {
  "link": "Use a public product link on the selected brand website.",
  "columns": "Check extra cells after the last header.",
  "text": "Use plain values up to 500 characters.",
  "name": "Use a product name up to 200 characters.",
  "option": "Add a variant ID, SKU, barcode, option or selling price.",
  "currency": "Check the India catalogue and use INR.",
  "stock": "Use a non-negative whole stock quantity or leave it blank.",
  "price": "Enter positive prices in rupees with at most two decimal places.",
  "product": "Use one URL per product ID.",
  "duplicate": "Resolve conflicting product details or option values for the same ID.",
  "conflict": "Check the saved product ID, URL and all previous options before replacing this draft.",
  "invalid": "Check the product name, prices, options, data size and public brand links."
};
function correction(code,field) {
  return Object.assign(Error((field ? field+" · " : "")+reasons[code]),{code});
}
function publicLink(path,origin) {
  try {
    const u=new URL(path,origin);
    if (!path || u.protocol!=="https:" || u.origin!==origin || u.username || u.password ||
        u.port || u.href.length>2048 || u.pathname==="/" ||
        /(^|\/)(cart|account|login|checkout|orders?|logout|admin|wp-admin|customer|password|payment|wishlist|add-to-cart)(\/|$)/i.test(decodeURIComponent(u.pathname)) ||
        [...u.searchParams.keys()].some(k=>/cart|checkout|token|secret|password|action|auth|session|signat|nonce|email|customer|^(code|key|api[_-]?key|x-amz-.*)$/i.test(k))) throw Error();
    for (const k of [...u.searchParams.keys()]) if (/^(utm_.*|gclid|fbclid|msclkid|_pos|_sid|_ss)$/i.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    u.hash="";
    u.pathname=u.pathname.replace(/\/+$/,"");
    return u.href;
  } catch { throw correction("link"); }
}

function readOption(row,columns,origin) {
  if(row.length>columns.length && row.slice(columns.length).some(text)) throw correction("columns");
  const values={};
  columns.forEach((field,i)=>{
    const value=text(row[i]);
    if (!field || !value) return;
    if (/^[=+@-]/.test(value) || value.length>500 || /[<>]/.test(value))
      throw correction("text",fields[field]);
    values[field]=value;
  });
  const {url:link,productId:id,name,brand,category,currency,variantId,optionUrl,...option}=values;
  if (!name || name.length>200) throw correction("name");
  if (!variantId && !option.sku && !option.barcode && !option.size && !option.color &&
      !option.flavour && !option.weight && !option.pack && !option.sourcePrice)
    throw correction("option");
  if (currency && currency.toUpperCase()!=="INR") throw correction("currency");
  if (option.stock && !/^\d{1,7}$/.test(option.stock)) throw correction("stock");
  for(const k of ["sourcePrice","regularPrice","mrp"]) if(option[k]){
    option[k]=option[k].replace(/^₹\s*/,"");
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(option[k]) || Number(option[k])<=0)
      throw correction("price",fields[k]);
  }
  if(variantId) option.id=variantId;
  if(optionUrl) option.url=publicLink(optionUrl,origin);
  return {product:{name,id,url:publicLink(link,origin),brand,category,currency:currency?.toUpperCase()},option};
}

export function previewFile(data,origin,columns=mappingFor({data})) {
  const mapped=columns.filter(Boolean);
  if (!mapped.includes("name") || !mapped.includes("url")) throw Error("Map both Product and URL to preview the file.");
  if (new Set(mapped).size!==mapped.length || mapped.some(k=>!Object.hasOwn(fields,k)))
    throw Error("Choose each field once. Ignore columns you don’t need.");
  const identities=new Map(), groups=new Map(), rejected=[];
  let duplicates=0, choices=0;
  for(let index=1;index<data.length;index++){
    const row=index+1, values=data[index];
    if (!values.some(text)) continue;
    try {
      const {product,option}=readOption(values,columns,origin);
      const {url,id}=product;
      const variantKey=option.id ? "id:"+option.id : option.sku ? "sku:"+option.sku : option.barcode ? "code:"+option.barcode :
        JSON.stringify([option.size,option.color,option.weight,option.weightUnit,option.flavour,option.pack]);
      let group=groups.get(url);
      if (id && identities.has(id) && identities.get(id)!==url) throw correction("product");
      if (!group) {
        group={product,items:new Map()};
        groups.set(url,group);
        if (id) identities.set(id,url);
      }
      if (JSON.stringify(group.product)!==JSON.stringify(product)) throw correction("duplicate");
      const old=group.items.get(variantKey);
      if (old) {
        if (old.invalid || JSON.stringify(old.option)!==JSON.stringify(option)) {
          if (!old.invalid) {
            old.invalid=true;
            rejected.push({row:old.row,reason:reasons.duplicate,code:"duplicate"});
          }
          throw correction("duplicate");
        }
        duplicates++;
        continue;
      }
      group.items.set(variantKey,{row,option});
    } catch(e){rejected.push({row,reason:e.message,code:e.code || "invalid"});}
  }
  const rows=[],lines=[];
  for(const {product,items} of groups.values()){
    const valid=[...items.values()].filter(item=>!item.invalid);
    if (!valid.length) continue;
    if (valid.length>1000) throw Error("Use at most 1,000 options per product.");
    rows.push({...product,variants:valid.map(item=>item.option)});
    lines.push(valid.map(item=>item.row));
    choices+=valid.length;
  }
  if (rows.length>2000 || new Blob([JSON.stringify(rows)]).size>950000)
    throw Error("Split the file into smaller batches of no more than 2,000 products.");
  if(!rows.length && !rejected.length) throw Error("Add at least one option beneath the headers.");
  return {rows,choices,lines,duplicates,rejected:rejected.sort((a,b)=>a.row-b.row)};
}

// Legacy callers expect the entire file to be valid.
export function fileProducts(data,origin) {
  const {rows,rejected}=previewFile(data,origin);
  if (rejected.length) throw Error("Row "+rejected[0].row+" · "+rejected[0].reason);
  if (!rows.length) throw Error("Add products to the file.");
  return rows;
}
export async function catalogueFile(file,origin) {
  return fileProducts((await readCatalogue(file)).data,origin);
}
export function downloadSheet(rejected) {
  // Never export arbitrary supplier cells or signed URLs in the error report.
  const data=rejected ? [["Source row","Correction"],...rejected.map(r=>[r.row,r.reason])] : [Object.values(fields)];
  const csv="\ufeff"+Papa.unparse(data,{quotes:true,escapeFormulae:true})+"\r\n";
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  a.download=rejected ? "GymDrobe-rejected-rows.csv" : "GymDrobe-product-template.csv";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
