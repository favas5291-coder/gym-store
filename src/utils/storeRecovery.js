// No account, reservations, side effects, third party requests or billing guesses.
export const leggings = "6b1e3a036d59792a103b2a3c";
const cap = "6b1e3ab16d59792a103b2b08";
const pin = "673001";
const tests = [
  {id:cap, selectedColor:"Brown",selectedSize:null,quantity:1},
  {id:leggings,selectedColor:"Lavender",selectedSize:"M",quantity:1},
  {id:"6b1e3abe6d59792a103b2b16",selectedColor:"Red",selectedSize:null,quantity:1},
];
export function validQuote(data, item) {
  const q=data?.quote, line=q?.items?.[0], d=q?.deliveryReview, p=q?.pricing;
  return data?.success===true && q?.inventoryReserved===false &&
    q.checkoutPaymentAvailable===true && q.items?.length===1 &&
    line?.product===item.id && line.quantity===1 && line.selectedColor===item.selectedColor &&
    (line.selectedSize||null)===item.selectedSize && d?.available===true && d.ready===true &&
    d.pincode===pin && Date.parse(d.validUntil)>Date.now() && p?.currency==="INR" &&
    [line.price,p.finalTotal,p.totalAfterCoupon,p.shipping].every(x=>Number.isFinite(x)&&x>=0) &&
    line.price>0 && p.finalTotal>0 && line.price===p.subtotal &&
    Math.round(100*p.finalTotal)===Math.round(100*p.totalAfterCoupon)+Math.round(100*p.shipping);
}

export async function checkStore(site,api,request=fetch) {
  const rows=[];
  async function probe(name,url,validate,body) {
    const started=Date.now();
    let status, result="Unavailable";
    try {
      const r=await request(url,{
        cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(12000),
        ...(body && {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),
      });
      status=r.status;
      const json=r.headers.get("content-type")?.includes("application/json");
      const data=json ? await r.json() : await r.text();
      if(r.ok)result=validate(data)?"Operational":"Invalid response";
      else if(body && [400,409].includes(status) && data?.success===false &&
        ["INVALID_VARIANT","PRODUCT_PRICE_INVALID","SUPPLIER_RECHECK_REQUIRED","STOCK_UNAVAILABLE","PRODUCT_UNAVAILABLE"].includes(data.code))
        result="Item rejected";
    }catch{/* Sanitized outcome only. */}
    rows.push({name,status,result,ms:Date.now()-started});
    return result;
  }
  const html=text=>typeof text==="string" && /<title[^>]*>[^<]*GymDrobe/i.test(text) && /<script[^>]+type="module"/.test(text);
  const [,,health,product] = await Promise.all([
    probe("Home",site+"/",html),
    probe("Product page",site+"/product/"+leggings,t=>html(t)&&/Easy Move Leggings/i.test(t)),
    probe("API",api+"/health",d=>d?.success===true && /GymDrobe API/.test(d.message)),
    probe("Catalogue",api+"/products/"+leggings,d=>d?.success===true && (d.product?._id||d.product?.id)===leggings),
  ]);
  if(health==="Operational" && product==="Operational"){
    for(const item of tests){
      const outcome=await probe("Quote · "+item.selectedColor,api+"/payments/checkout/quote",d=>validQuote(d,item),
        {items:[item],pincode:pin,deliveryMethod:"standard",paymentMethod:"razorpay"});
      if(outcome!=="Item rejected")break;
    }
  }else rows.push({name:"Quote",result:"Skipped until API recovery"});
  const checked=rows.filter(r=>r.result!=="Item rejected");
  return {at:new Date().toISOString(),rows,healthy:checked.every(r=>r.result==="Operational") &&
    rows.some(r=>r.name.startsWith("Quote")&&r.result==="Operational")};
}
