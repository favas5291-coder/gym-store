import test from "node:test";
import assert from "node:assert/strict";
import {checkStore,leggings} from "../src/utils/storeRecovery.js";
const html = '<title>Easy Move Leggings | GymDrobe</title><script type="module">';
function setup({bad=false,reserve=false,decline=false}={}){
  const calls=[];
  const request=async(url,opts)=>{
    assert.equal(opts.credentials,"omit");
    assert.equal(opts.cache,"no-store");
    if(url.endsWith("/health"))return Response.json({success:true,message:"GymDrobe API is running"});
    if(url.includes("/products/"))return bad?new Response(html):Response.json({success:true,product:{_id:leggings}});
    if(!opts.method)return new Response(html);
    assert.ok(url.endsWith("/checkout/quote"));
    const {items:[item],pincode}=JSON.parse(opts.body);
    calls.push(item);
    if(decline && calls.length===1)return Response.json({success:false,code:"PRODUCT_UNAVAILABLE"},{status:409});
    return Response.json({success:true,quote:{inventoryReserved:reserve,checkoutPaymentAvailable:true,
      items:[{...item,product:item.id,price:199}],deliveryReview:{available:true,ready:true,pincode,validUntil:new Date(Date.now()+60000)},
      pricing:{subtotal:199,shipping:10,totalAfterCoupon:199,finalTotal:209,currency:"INR"}}});
  };
  return {check:()=>checkStore("https://site.test","https://api.test",request),calls};
}
test("HTML 200 pretending to be product data never triggers a quote",async()=>{
  const {check,calls}=setup({bad:true});
  assert.equal((await check()).healthy,false);
  assert.equal(calls.length,0);
});
test("held item advances to a different variant, no transaction",async()=>{
  const {check,calls}=setup({decline:true});
  assert.equal((await check()).healthy,true);
  assert.equal(calls[1].id,leggings);
});
test("reserving checkout is unsafe",async()=>{
  assert.equal((await setup({reserve:true}).check()).healthy,false);
});
