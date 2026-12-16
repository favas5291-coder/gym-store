import { useCallback, useEffect, useRef, useState } from "react";
import "./PrivateCatalogue.css";

const date = d => d ? new Date(d).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})+" IST" : "Not checked";
function Products({read,id}) {
  const [page,show]=useState(null);
  const [error,warn]=useState("");
  const [pending,wait]=useState(false);
  async function more(){
    try {
      wait(true);
      warn("");
      const data=await read("/"+id+(page?.next ? "?after="+page.next : ""));
      show({items:[...(page?.items||[]),...data.items],next:data.next});
    } catch(e) { warn(e.message); }
    finally { wait(false); }
  }
  return <>
    {page?.items.map(item=><details key={item._id}>
      <summary>{item.facts.name} · {item.options.length} {item.options.length===1?"option":"options"}</summary>
      <a href={item.url} target="_blank" rel="noopener noreferrer">Original product</a>
      <p>{item.method==="page" ? "Individual page" : item.method==="file" ? "Spreadsheet" : "Catalogue"} · {date(item.observedAt)}</p>
      <p>All values are unverified. These items cannot be ordered from a draft.</p>
      {item.options.map((v,i)=><p key={i} className="dc-choice">{Object.entries(v).map(([key,value])=><span key={key}>{({sourcePrice:"Source price",mrp:"Reported MRP",regularPrice:"Comparison price",id:"Variant",sku:"SKU"})[key] || key} <strong>{String(value)}</strong></span>)}</p>)}
    </details>)}
    {error && <p role="alert">{error}</p>}
    {(!page || page.next) && <button type="button" disabled={pending} onClick={more}>{pending?"Reading…":page?"View more drafts":"Review products"}</button>}
  </>;
}
export default function PrivateCatalogue({token,request,busy,onConnect}) {
  const [open,toggle]=useState(false);
  const [jobs,list]=useState(null);
  const [sending,submit]=useState(false);
  const [notice,tell]=useState("");
  const [error,warn]=useState("");
  const [reload,refresh]=useState(0);
  const file=useRef(null), urls=useRef(null);
  const read=useCallback((suffix="",signal)=>request(token,"/drafts"+suffix,"GET",undefined,signal),[request,token]);
  useEffect(()=>{
    if(!open) return;
    const controller=new AbortController();
    let timeout;
    async function run(){
      try {
        const {drafts}=await read("",controller.signal);
        if(controller.signal.aborted) return;
        list(drafts);
        if(drafts.some(j=>j.active)) timeout=setTimeout(run,4000);
      } catch(e){ if(!controller.signal.aborted) warn(e.message); }
    }
    run();
    return ()=>{ controller.abort(); clearTimeout(timeout); };
  },[open,reload,read]);
  async function stage(event) {
    event.preventDefault();
    if(sending||busy) return;
    submit(true); tell(""); warn("");
    try {
      const sites=urls.current.value.trim().split(/\s+/).filter(Boolean).map(v=>/^https?:\/\//i.test(v)?v:"https://"+v);
      const upload=file.current.files?.[0];
      if(upload && sites.length!==1) throw Error("For a file, enter one official brand URL.");
      const rows=upload ? await (await import("../utils/catalogueSheet.js")).catalogueFile(upload,new URL(sites[0]).origin) : undefined;
      const {results}=await request(token,"/drafts","POST",{urls:sites,rows});
      const accepted=results.filter(r=>r.queued).length;
      tell(accepted+" queued. "+results.filter(r=>!r.queued).map(r=>r.origin+" · "+r.message).join(" "));
      if(accepted===results.length){ urls.current.value=""; file.current.value=""; }
      refresh(n=>n+1);
    } catch(e){ warn(e.message); }
    finally{submit(false);}
  }
  return <details className="pi-panel dc-panel" onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>Import to private drafts <span>Supplier setup can wait</span></summary>
    <p>Save product details from permitted sources. We’ll check them again when you connect a supplier.</p>
    <form onSubmit={stage}>
      <label>Official URLs · one per brand
        <textarea ref={urls} rows={2} required placeholder="https://brand.example/products" />
      </label>
      <small>Up to 20 websites, collections, products or public feeds. Leave out passwords and access tokens.</small>
      <label>Optional product file for one brand
        <input type="file" accept=".csv,.xlsx" ref={file} />
      </label>
      <small>Use Product, URL and SKU. Include Variant ID, Colour, Size, Weight, Flavour, Pack, Currency, Price, MRP and Stock where known. One row per option.</small>
      <div className="pi-actions">
        <button disabled={sending || busy}>{sending?"Queueing…":"Import all products to drafts"}</button>
        <button type="button" onClick={()=>{warn(""); refresh(n=>n+1);}}>Refresh drafts</button>
      </div>
    </form>
    <div role="status">{notice}</div>
    {error && <p role="alert">{error}</p>}
    {jobs?.map(j=><article key={j._id}>
      <header><strong>{new URL(j.origin).hostname}</strong> <span>{j.status}</span></header>
      <p>{j.products??(j.observedAt?0:"—")} {j.products===1?"product":"products"} · {j.choices??(j.observedAt?0:"—")} {j.choices===1?"option":"options"} · {j.kind==="file"?"Spreadsheet":[j.pages??"—","from pages ·",j.bulk??"—","from bulk"].join(" ")}</p>
      <small>Last page saved · {date(j.observedAt)}<br/>{j.checked} checked · {j.added} added · {j.repeated} repeated · {j.skipped} skipped</small>
      {j.notice && <p>{j.notice}</p>}
      <div className="pi-actions">
        <button type="button" disabled={busy} onClick={()=>onConnect(j.origin)}>Set up supplier</button>
        {!j.active && <button type="button" onClick={()=>{urls.current.value=j.entry; urls.current.focus();}}>Use URL again</button>}
      </div>
      {j.products>0 && <Products key={j.observedAt} read={read} id={j._id}/>}
    </article>)}
  </details>;
}
