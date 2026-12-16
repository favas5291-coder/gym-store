import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./PrivateCatalogue.css";

const date = d => d ? new Date(d).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})+" IST" : "Not checked";
const title = key=>({sourcePrice:"Source price",mrp:"Reported MRP",regularPrice:"Comparison price",id:"Variant",
  sku:"SKU",color:"Colour",weight:"Net weight",pack:"Pack count",nutritionPer100g:"Nutrition per 100 g"}[key] ||
  (key[0].toUpperCase()+key.slice(1).replace(/[A-Z]/g,letter=>" "+letter.toLowerCase())));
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
      {Object.keys(item.facts).length>1 && <p className="dc-choice">{Object.entries(item.facts).filter(([key])=>key!=="name")
        .map(([key,value])=><span key={key}>{title(key)} <strong>{String(value)}</strong></span>)}</p>}
      {item.options.map((v,i)=><p key={i} className="dc-choice">{Object.entries(v).map(([key,value])=><span key={key}>{title(key)} <strong>{String(value)}</strong></span>)}</p>)}
    </details>)}
    {error && <p role="alert">{error}</p>}
    {(!page || page.next) && <button type="button" disabled={pending} onClick={more}>{pending?"Reading…":page?"View more drafts":"Review products"}</button>}
  </>;
}
const readTools=()=>import("../utils/catalogueSheet.js");
function Rejects({items}) {
  if (!items?.length) return null;
  return <div className="dc-rejects">
    <strong>{items.length} {items.length===1 ? "row needs" : "rows need"} correction</strong>
    <ul>{items.slice(0,3).map(({row,reason})=><li key={row}>Row {row} · {reason}</li>)}</ul>
    <button type="button" className="dc-link" onClick={async()=> (await readTools()).downloadSheet(items)}>
      Download rejected rows (CSV)
    </button>
  </div>;
}

function Preview({sheet,preview,onChange}) {
  const {columns,saved,error,rows,choices,rejected,duplicates}=preview;
  const {fields}=sheet.tools;
  return <section className="dc-preview" aria-label="File preview">
    <details open={Boolean(error)}>
      <summary>Match columns {saved && "· Saved mapping"}</summary>
      <small>We save the mapping for this website and exact header layout after import.</small>
      <div className="pi-fields">
        {columns.map((value,i)=><label key={i}>{sheet.data[0][i] || "Column "+(i+1)}
          <select value={value} onChange={e=>onChange(columns.map((c,j)=>i===j?e.target.value:c))}>
            <option value="">Ignore column</option>
            {Object.entries(fields).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select>
        </label>)}
      </div>
    </details>
    {error ? <p role="alert">{error}</p> : <>
      <strong role="status">Ready · {rows.length} {rows.length===1?"product":"products"} · {choices} {choices===1?"option":"options"}</strong>
      {duplicates>0 && <small> · {duplicates} repeated rows ignored</small>}
      <div className="dc-sample">
        {rows.slice(0,3).flatMap(p=>p.variants.slice(0,3).map(o=>({p,o}))).slice(0,3).map(({p,o},i)=>
          <div key={i}><strong>{p.name}</strong>
            <span>{[o.sku || o.id || o.barcode,o.flavour,o.color,o.size,[o.weight,o.weightUnit].filter(Boolean).join(" "),o.pack&&"Pack "+o.pack].filter(Boolean).join(" · ")}</span>
            <small>{o.sourcePrice ? "₹"+o.sourcePrice : "Price unknown"} · {o.stock!=null ? "Stock "+o.stock : "Stock unknown"}</small>
          </div>)}
      </div>
      <Rejects items={rejected}/>
    </>}
  </section>;
}

export default function PrivateCatalogue({token,request,busy,onConnect,initialOrigin="",viewJob}) {
  const [open,toggle]=useState(Boolean(initialOrigin));
  const [jobs,list]=useState(null);
  const [sending,submit]=useState(false);
  const [notice,tell]=useState("");
  const [error,warn]=useState("");
  const [reload,refresh]=useState(0);
  const [entry,setEntry]=useState(initialOrigin);
  const [sheet,setSheet]=useState(null);
  const [report,setReport]=useState([]);
  const [manual,map]=useState(null);
  const file=useRef(null), urls=useRef(null), focusedJob=useRef(null);
  useEffect(()=>{
    if(!viewJob?.id) return;
    toggle(true);
    refresh(n=>n+1);
  },[viewJob]);
  useEffect(()=>{
    if(!viewJob?.id || !open) return;
    const row=document.getElementById("draft-"+viewJob.id);
    if(row && focusedJob.current!==viewJob) {
      focusedJob.current=viewJob;
      row.focus({preventScroll:true});
      row.scrollIntoView({block:"center"});
    }
  },[open,jobs,viewJob]);
  const read=useCallback((suffix="",signal)=>request(token,"/drafts"+suffix,"GET",undefined,signal),[request,token]);
  useEffect(()=>{
    if(!open) return;
    const controller=new AbortController();
    let timeout,pending=false;
    async function run(){
      clearTimeout(timeout);
      if (document.hidden || pending || controller.signal.aborted) return;
      pending=true;
      try {
        const {drafts}=await read("",controller.signal);
        if(controller.signal.aborted) return;
        list(drafts);
        if(drafts.some(j=>j.active)) timeout=setTimeout(run,4000);
      } catch(e){ if(!controller.signal.aborted) warn(e.message); }
      finally { pending=false; }
    }
    run();
    document.addEventListener("visibilitychange",run);
    return ()=>{ controller.abort(); clearTimeout(timeout); document.removeEventListener("visibilitychange",run); };
  },[open,reload,read]);

  const sites=entry.trim().split(/\s+/).filter(Boolean).map(v=>/^https?:\/\//i.test(v)?v:"https://"+v);
  let origin;
  if (sites.length===1) {
    try { origin=new URL(sites[0]).origin; } catch { /* Incomplete address */ }
  }
  const mapping=jobs?.find(j=>j.origin===origin)?.mapping;
  const preview=useMemo(()=>{
    if(!sheet?.data) return null;
    const columns=manual || sheet.tools.mappingFor(sheet,mapping);
    const saved=columns===mapping?.columns;
    try {
      if(!origin) throw Error("For a file, enter one official brand URL.");
      return {columns,saved,...sheet.tools.previewFile(sheet.data,origin,columns)};
    } catch(e) { return {columns,saved,error:e.message}; }
  },[sheet,manual,mapping,origin]);

  async function chooseFile() {
    const selected=file.current.files?.[0];
    map(null); warn(""); tell(""); setReport([]);
    setSheet(selected?{reading:true}:null);
    if (!selected) return;
    try {
      const tools=await readTools();
      const result=await tools.readCatalogue(selected);
      if(file.current?.files?.[0]===selected) setSheet({...result,tools});
    } catch(e) {
      if (file.current?.files?.[0]===selected) setSheet({error:e.message});
    }
  }
  const disabled=sending || busy || Boolean(sheet && !preview?.rows?.length);
  async function downloadCorrections(id) {
    try {
      const [{corrections},tools]=await Promise.all([read("/"+id+"/corrections"),readTools()]);
      tools.downloadSheet(corrections.map(([row,code])=>({row,reason:tools.reasons[code] || tools.reasons.invalid})));
    } catch(e){ warn(e.message); }
  }
  async function stage(event) {
    event.preventDefault();
    if(disabled) return;
    submit(true); tell(""); warn(""); setReport([]);
    try {
      const payload={urls:sites};
      if(sheet) {
        payload.rows=preview.rows;
        payload.lines=preview.lines;
        payload.corrections=preview.rejected.map(r=>[r.row,r.code]);
        if (new Blob([JSON.stringify(payload)]).size>1000000) throw Error("Split the file into smaller batches.");
        if(sheet.layout) payload.mapping={layout:sheet.layout,columns:preview.columns};
      }
      const {results,rejected=[]}=await request(token,"/drafts","POST",payload);
      const accepted=results.filter(r=>r.queued).length;
      tell(accepted+" queued. "+results.filter(r=>!r.queued).map(r=>r.origin+" · "+r.message).join(" "));
      if(accepted===results.length){
        if(preview) setReport([...preview.rejected,...rejected.flatMap(r=>preview.lines[r.row-1].map(row=>({row,reason:r.reason})))]);
        setEntry(initialOrigin); file.current.value=""; setSheet(null); map(null);
      }
      refresh(n=>n+1);
    } catch(e){ warn(e.message); }
    finally{submit(false);}
  }
  return <details className="pi-panel dc-panel" open={open} onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>{initialOrigin ? "Upload official catalogue" : "Import to private drafts"} <span>Supplier setup can wait</span></summary>
    <p>Save product details from permitted sources. We’ll check them again when you connect a supplier.</p>
    <form onSubmit={stage}>
      <fieldset disabled={sending || busy}>
        <label>{initialOrigin ? "Official website" : "Official URLs · one per brand"}
          <textarea ref={urls} value={entry} onChange={e=>{setEntry(e.target.value); map(null);}}
            readOnly={Boolean(initialOrigin)} rows={initialOrigin?1:2} required placeholder="https://brand.example/products" />
        </label>
        {!initialOrigin && <small>Up to 20 websites, collections, products or public feeds. Leave out passwords and access tokens.</small>}
        <label>{initialOrigin ? "Official catalogue file" : "Optional product file for one brand"}
          <input type="file" accept=".csv,.xlsx" ref={file} onChange={chooseFile} required={Boolean(initialOrigin)} />
        </label>
        <small>CSV or XLSX up to 5 MB. Use one row per option with product name, URL and SKU.
          Keep IDs as text, prices in rupees and stock blank when unknown. Include weight units and pack count.</small>
        <div><button type="button" className="dc-link" onClick={async()=> (await readTools()).downloadSheet()}>Download product template (CSV)</button></div>
        {sheet?.reading && <p role="status">Reading file…</p>}
        {sheet?.error && <p role="alert">{sheet.error}</p>}
        {preview && <Preview {...{sheet,preview}} onChange={map}/>}
        <div className="pi-actions">
          <button disabled={disabled || (Boolean(initialOrigin) && !sheet)}>{sending?"Queueing…":"Import all products"}</button>
          <button type="button" onClick={()=>{warn(""); refresh(n=>n+1);}}>Refresh drafts</button>
        </div>
      </fieldset>
    </form>
    <div role="status">{notice}</div>
    <Rejects items={report}/>
    {error && <p role="alert">{error}</p>}
    {jobs?.filter(j=>!initialOrigin || j.origin===initialOrigin).map(j=><article key={j._id} id={"draft-"+j._id} tabIndex={-1}>
      <header><strong>{new URL(j.origin).hostname}</strong> <span>{j.status}</span></header>
      <p>{j.products??(j.observedAt?0:"—")} {j.products===1?"product":"products"} · {j.choices??(j.observedAt?0:"—")} {j.choices===1?"option":"options"} · {j.kind==="file"?"Spreadsheet":[j.pages??"—","from pages ·",j.bulk??"—","from bulk"].join(" ")}</p>
      <small>Last page saved · {date(j.observedAt)}<br/>{j.checked} checked · {j.added} added · {j.repeated} repeated · {j.skipped} skipped</small>
      {j.notice && <p>{j.notice}</p>}
      {j.fileRejected>0 && !j.active && <button type="button" className="dc-link"
        onClick={()=>downloadCorrections(j._id)}>Download corrections ({j.fileRejected} {j.fileRejected===1?"row":"rows"})</button>}
      {!initialOrigin && <div className="pi-actions">
        <button type="button" disabled={busy} onClick={()=>onConnect(j.origin)}>Set up supplier</button>
        {!j.active && <button type="button" disabled={sending} onClick={()=>{setEntry(j.entry); map(null); urls.current.focus();}}>Use URL again</button>}
      </div>}
      {j.products>0 && <Products key={j.observedAt} read={read} id={j._id}/>}
    </article>)}
  </details>;
}
