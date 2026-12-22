import {normalizeCartItem,validateCartItem,getCartItemKey} from "../utils/cartUtils.js";

export const productKey = p => String(p._id || p.id);
export const identifiers = rows => rows.map(r=>({
  id:productKey(r), selectedSize:r.selectedSize || null,
  selectedColor:r.selectedColor || null, quantity:r.quantity,
}));
export function resolveSelection(items,products) {
  const seen = new Set();
  return items.map(row=>{
    const p = products.find(p=>productKey(p)===row.id);
    const args = [p,row.quantity,row.selectedSize,row.selectedColor];
    const check = validateCartItem(...args);
    if(!check.valid) throw Error(check.message);
    const item = normalizeCartItem(...args);
    if(seen.has(getCartItemKey(item))) throw Error("Edit the quantity on the existing line.");
    seen.add(getCartItemKey(item));
    return item;
  });
}

export async function assisted(token,body,redeem=false) {
  const url = (import.meta.env.VITE_API_URL || "http://localhost:5000/api").replace(/\/+$/,"")
    + "/payments/" + (redeem ? "assisted-checkout/redeem" : "admin/assisted-checkout");
  const r = await fetch(url,{method:"POST",cache:"no-store",redirect:"error",
    signal:AbortSignal.timeout(30000),headers:{"Content-Type":"application/json",
      ...(token && {Authorization:"Bearer "+token})},body:JSON.stringify(body)});
  const data = await r.json().catch(()=>null);
  if(!r.ok || !data?.success) throw Error(data?.message || "Checkout could not be verified. Try again later.");
  return data;
}
