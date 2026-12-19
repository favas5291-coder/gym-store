import {useEffect, useState} from "react";
import {Link} from "react-router-dom";

// Kept out of the shopping store. This data cannot enable a purchase.
export default function UnavailableCatalogue({id, search = ""}) {
  const [directory,set] = useState([]);
  const [limit,more] = useState(8);
  useEffect(()=>{
    const controller = new AbortController();
    fetch("/browse-directory.json",{signal:controller.signal,credentials:"omit"})
      .then(r=>r.ok ? r.json() : []).then(list=>{
        if(Array.isArray(list)) set(list.filter(p=>/^\/product\/[\w-]+$/.test(p?.route) && typeof p.title==="string"));
      }).catch(()=>{});
    return ()=>controller.abort();
  },[]);
  const rows = directory.filter(p=>id ? p.route==="/product/"+id : p.title.toLowerCase().includes(search.toLowerCase()));
  if(!rows.length) return null;
  return <section aria-label="Saved catalogue" style={{margin:"24px auto",maxWidth:id?300:960}}>
    <p>Saved catalogue · Price and availability need a live check. Please retry before ordering.</p>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(140px,100%),1fr))",gap:16}}>
      {rows.slice(0,limit).map(row=><Link key={row.route} to={row.route}>
        {row.image && <img src={row.image} loading="lazy" alt="" style={{width:"100%",aspectRatio:"4/5",objectFit:"cover",borderRadius:8}}/>}
        {row.title}
      </Link>)}
    </div>
    {rows.length>limit && <button className="button secondary" type="button" onClick={()=>more(limit+12)}>Show more saved products</button>}
  </section>;
}
