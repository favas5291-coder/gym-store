import {useState,useRef} from "react";
import {useCatalog} from "../context/CatalogContext.jsx";
import {getCustomerList} from "../services/customerAdminApi.js";
import {assisted,identifiers,productKey,resolveSelection} from "../services/orderSelection.js";
import "./CustomerOrder.css";

const money = n=>Number(n).toLocaleString("en-IN",{style:"currency",currency:"INR"});
const empty = {paymentMethod:"razorpay", deliveryMethod:"standard",pincode:"",account:"",authorized:false};

export default function CustomerOrder({token}) {
  const catalog = useCatalog();
  const [search,find] = useState(""), [customer,lookup] = useState("");
  const [accounts,list] = useState([]), [product,choose] = useState(null);
  const [size,pickSize] = useState(""), [color,pickColor] = useState("");
  const [rows,update] = useState([]), [form,edit] = useState(empty);
  const [result,set] = useState(null), [busy,wait] = useState(false);
  const [message,say] = useState("");
  const lock = useRef(false);
  const q = search.trim().split("/product/").pop().split(/[?#]/)[0].toLowerCase();
  const matches = q && catalog.loaded ? catalog.products.filter(p=>
    [productKey(p),p.slug,p.name,p.sku,p.brand,...(p.variantSkus||[]).map(v=>v.sku)]
      .some(v=>String(v||"").toLowerCase().includes(q))).slice(0,10) : [];
  const change = patch=>{set(null);say("");edit({...form,...patch})};
  function select(p){choose(p);pickSize(p?.sizes?.length===1?p.sizes[0]:"");pickColor(p?.colors?.length===1?p.colors[0]:"")}
  function add(){
    try{
      const items = [...identifiers(rows),{id:productKey(product),quantity:1,selectedSize:size||null,selectedColor:color||null}];
      update(resolveSelection(items,catalog.products));select(null);find("");change({});
    }catch(e){say(e.message)}
  }
  async function run(task){
    if(lock.current)return;
    lock.current=true;wait(true);say("");
    try{await task()}catch(e){say(e.message)}finally{wait(false);lock.current=false}
  }
  const quote=result?.quote;
  return <details className="gd-compose" onToggle={e=>{if(e.currentTarget.open)catalog.ensureProducts().catch(()=>say("Catalogue unavailable. Retry when service returns."))}}>
    <summary>Create customer order</summary>
    <p>Prepare a selection for a customer. They confirm delivery details and complete payment in checkout.</p>
    <fieldset disabled={busy || !!result?.secret}>
      <label><input type="checkbox" checked={form.authorized} onChange={e=>change({authorized:e.target.checked})}/> Customer authorised this order</label>
      {form.authorized && <div>
        <label>Customer lookup (optional)<input value={customer} placeholder="Name, phone or email" onChange={e=>{lookup(e.target.value);list([]);change({account:""})}}/></label>
        <button type="button" disabled={customer.trim().length<3} onClick={()=>run(async()=>{
          const data=await getCustomerList(token,{search:customer.trim(),page:1,limit:25});
          list(data.customers);if(!data.customers.length)say("No matching customer.");
        })}>Find customer</button>
        {!!accounts.length && <select aria-label="Customer account" value={form.account} onChange={e=>change({account:e.target.value})}>
          <option value="">Guest link</option>{accounts.map(c=><option key={c.id} value={c.id}>{c.name} · {c.email}</option>)}
        </select>}
      </div>}
      <label>Product, SKU or GymDrobe URL<input value={search} onChange={e=>{find(e.target.value);select(null)}}/></label>
      {catalog.fullCatalogError && <button onClick={()=>catalog.ensureProducts()}>Retry loading catalogue</button>}
      {q && !catalog.loaded && !catalog.fullCatalogError && <span>Loading products…</span>}
      {q && catalog.loaded && !matches.length && <span>No match in the live catalogue.</span>}
      {!product && matches.map(p=><button type="button" key={productKey(p)} onClick={()=>select(p)}>{p.name} · {p.sku||productKey(p)}</button>)}
      {product && <div className="gd-options"><strong>{product.name}</strong>
        {[[product.colors,"Colour / flavour",color,pickColor],[product.sizes,"Size / weight / pack",size,pickSize]].map(([values,label,current,pick])=>values?.length ?
          <label key={label}>{label}<select value={current} onChange={e=>pick(e.target.value)}><option value="">Choose</option>
          {values.map(v=><option key={v}>{v}</option>)}</select></label>:null)}
        <button type="button" onClick={add}>Add item</button></div>}
      {rows.map((r,i)=><div className="gd-options" key={i}>
        {r.image && <img src={r.image} width="58" alt=""/>}
        <span>{r.name} · {[r.selectedColor,r.selectedSize,r.variantSku||r.sku].filter(Boolean).join(" · ")}</span>
        <label>Quantity<input type="number" min="1" max="99" value={r.quantity||""} onChange={e=>{
          update(rows.map((v,n)=>n===i?{...v,quantity:Number(e.target.value)}:v));change({});
        }}/></label>
        <button onClick={()=>{update(rows.filter((_,n)=>n!==i));change({})}}>Remove</button>
      </div>)}
      <div className="gd-options">
        <label>Delivery PIN<input maxLength={6} inputMode="numeric" value={form.pincode} onChange={e=>change({pincode:e.target.value})}/></label>
        <label>Delivery<select value={form.deliveryMethod} onChange={e=>change({deliveryMethod:e.target.value})}>
          <option value="standard">Standard</option><option value="express">Express</option></select></label>
        <label>Payment<select value={form.paymentMethod} onChange={e=>change({paymentMethod:e.target.value})}>
          <option value="razorpay">Online</option><option value="cod-partial">COD with advance</option></select></label>
      </div>
      {quote && <section><h3>Review order</h3>
        {quote.items.map((r,i)=><p key={i}>{r.name} · {r.selectedColor} {r.selectedSize} × {r.quantity} · {money(r.price*r.quantity)}</p>)}
        <p>Discount {money(quote.pricing.couponDiscount+quote.pricing.kitDiscount)} · Delivery {money(quote.pricing.shipping)}</p>
        <strong>Total {money(quote.pricing.finalTotal)} · Pay now {money(quote.payment.amountToPayNow)} · On delivery {money(quote.payment.amountDue)}</strong>
      </section>}
      <button type="button" className="primary" disabled={!rows.length || !form.authorized || !/^[1-9]\d{5}$/.test(form.pincode)}
        onClick={()=>run(async()=>{
          const next=await assisted(token,{...form,items:identifiers(rows),signature:result?.signature});
          if(quote && next.quote)say("The quote changed. Review it again.");
          set(next);
        })}>{busy?"Checking…":quote?"Create one-use checkout link":"Review price and delivery"}</button>
    </fieldset>
    {result?.secret && <section>
      <p>Ready for customer checkout until {new Date(result.expiresAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST. No order placed yet.</p>
      <input aria-label="Checkout link" readOnly onFocus={e=>e.target.select()} value={location.origin+"/checkout#order="+result.secret}/>
      <button onClick={()=>run(async()=>{await navigator.clipboard.writeText(location.origin+"/checkout#order="+result.secret);say("Checkout link copied.")})}>Copy checkout link</button>
      <button onClick={()=>{change(empty);list([]);lookup("");find("");update([]);select(null)}}>New draft</button>
    </section>}
    <p role="status">{message}</p>
  </details>;
}
