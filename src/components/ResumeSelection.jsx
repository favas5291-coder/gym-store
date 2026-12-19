import {useEffect,useState,useRef} from "react";
import {useCatalog} from "../context/CatalogContext.jsx";
import {useAuth} from "../context/AuthContext.jsx";
import {useStore} from "../context/StoreContext.jsx";
import {assisted,identifiers,resolveSelection} from "../services/orderSelection.js";

function read(key){
  try{
    const data=JSON.parse(localStorage.getItem(key));
    if(data?.until>Date.now() && Array.isArray(data.rows))return data;
    localStorage.removeItem(key);
  }catch{/* Device storage may be unavailable. */}
  return null;
}

export function SaveSelection({items,unavailable}){
  const store = useStore();
  const key = store.shoppingKey("gd-retry-selection");
  const [message,say] = useState("");
  const [saved,remember] = useState(()=>read(key));
  if (!items.length || items.some(i=>i.kitGroup) || (!unavailable && !saved && !message))return null;
  function save(){
    try{
      localStorage.setItem(key,JSON.stringify({until:Date.now()+86400000,rows:identifiers(items)}));
      remember(read(key));
      say("Selection saved on this device. No order has been placed and no payment has been taken.");
    }catch{say("This device could not save the selection.")}
  }
  return <aside className="notice">
    {unavailable ? <><p>Keep these choices for 24 hours. Recheck price, stock and delivery before paying.</p>
    <button type="button" className="button secondary" onClick={save}>Save my selection</button></> : saved && <p>A selection is saved on this device. Your live bag and checkout are separate.</p>}
    {message && <p role="status">{message}</p>}
    {saved && <button type="button" className="text-link" onClick={()=>{
      try{localStorage.removeItem(key);remember(null);say("Saved selection removed.")}catch{say("Unable to remove saved selection.")}}}>Remove saved selection</button>}
  </aside>;
}

export default function ResumeSelection({secret,finish}){
  const store=useStore(),catalog=useCatalog(),auth=useAuth();
  const key=store.shoppingKey("gd-retry-selection");
  const [saved,set]=useState(()=>read(key)), [message,say]=useState("");
  const [busy,wait]=useState(false),lock=useRef(false);
  const [draft,review]=useState(null);
  useEffect(()=>{if(secret)history.replaceState(history.state,"",location.pathname+location.search)},[secret]);
  const clear=()=>{try{localStorage.removeItem(key);set(null)}catch{say("Device storage is unavailable.")}};
  if(!secret && !saved)return null;
  async function open(){
    if(lock.current)return;
    lock.current=true;wait(true);say("");
    try{
      if(store.latestCart().length)throw Error("Review your existing bag first. This link has not been used.");
      const current=read(key);
      if(!secret && !current)throw Error("Saved selection expired or was removed.");
      const data=secret ? await assisted(auth.token,{secret},true) : {selection:{items:current.rows}};
      review(data);
    }catch(e){say(e.message)}finally{wait(false);lock.current=false}
  }
  let rows=[],error;
  if(draft && catalog.catalogReady){
    try{rows=resolveSelection(draft.selection.items,catalog.products)}catch(e){error=e.message}
  }
  function accept(){
    if(!secret && !read(key))return say("Saved selection expired.");
    if(store.latestCart().length)return say("Review your existing bag before adding these items.");
    if(!rows.length || !store.setCart(rows))return say("Check your bag before continuing.");
    if(!secret)clear();
    finish(draft.selection);
  }
  return <section className="page narrow" style={{paddingBlock:32}}>
    <h2>{secret?"Your prepared order":"Your saved selection"}</h2>
    <p>No payment will be started here. Review the latest prices and delivery in checkout.</p>
    {catalog.error && <button className="button" onClick={()=>catalog.refreshProducts()}>Retry connection</button>}
    {!draft && <button className="button" disabled={busy || !catalog.catalogReady} onClick={open}>
      {busy?"Checking…":!catalog.catalogReady?"Waiting for catalogue…":secret?"Review one-use link":"Check saved items"}</button>}
    {error && <p role="alert">{error}</p>}
    {rows.map((r,i)=><p key={i}>{r.name} · {r.selectedColor} {r.selectedSize} × {r.quantity} · ₹{r.price*r.quantity}</p>)}
    {draft?.quote && <p>Delivery ₹{draft.quote.pricing.shipping} · Total ₹{draft.quote.pricing.finalTotal} · PIN {draft.selection.pincode}</p>}
    {rows.length>0 && <button className="button" onClick={accept}>Add to bag and review checkout</button>}
    {message && <p role="alert">{message}</p>}
    {!secret && <button className="text-link" onClick={clear}>Remove saved selection</button>}
    <p><a href="/cart">Review my bag</a></p>
  </section>;
}
