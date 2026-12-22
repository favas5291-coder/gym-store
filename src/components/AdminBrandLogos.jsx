import { useEffect, useState } from "react";
import { brandLogoUrl, changeBrandLogo, getAdminBrands } from "../services/productApi";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import "./AdminBrandLogos.css";
import BrandPill from "./BrandPill";

function Editor({ brand, token, onSaved, onClose }) {
  const [website, setWebsite] = useState(brand.website);
  const [choices, setChoices] = useState([]);
  const [artwork, setArtwork] = useState(null);
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function run(fn) {
    setBusy(true); setMessage("");
    try { await fn(); } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  const preview = artwork ? "data:" + artwork.mime + ";base64," + artwork.base64 : brand.logoPath && !remove ? brandLogoUrl(brand.logoPath) : "";
  function upload(file) {
    if (!file) return;
    run(async () => {
      if (!["image/jpeg","image/png","image/webp","image/svg+xml"].includes(file.type) || file.size > 524288) throw Error("Choose a PNG, JPEG, static SVG or WebP under 512 KB.");
      const url = URL.createObjectURL(file);
      try { const img = new Image(); img.src = url; await img.decode(); } finally { URL.revokeObjectURL(url); }
      const base64 = await new Promise((resolve,reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(",")[1]); reader.onerror = reject; reader.readAsDataURL(file);
      });
      setArtwork(file.type === "image/svg+xml" ? (await changeBrandLogo("vector",token,{base64})).artwork : { mime:file.type, base64 }); setRemove(false);
    });
  }
  return <fieldset disabled={busy} className="gd-brand-editor">
    <legend>{brand.name}</legend>
    <Link className="text-link" to={"/admin/marketing/brand-promotions?brand=" + encodeURIComponent(brand.name)}>Promote brand →</Link>
    {brand.toReview?.length > 0 && <details><summary>Check {brand.toReview.length} possible catalogue issues</summary>
      <ul>{brand.toReview.map(({name,reason},index) => <li key={index}>{reason} — {name}</li>)}</ul>
      <Link to="/admin/products">Review products</Link></details>}
    <label>Official website<input type="url" value={website} placeholder="https://" onChange={e => {setWebsite(e.target.value); setChoices([]); if (artwork?.source) setArtwork(null);}} /></label>
    <button type="button" disabled={!website} onClick={() => run(async () => {
      const { candidates } = await changeBrandLogo("discover", token, { website });
      setChoices(candidates);
      setMessage(candidates.length ? "Choose artwork to preview." : "No suitable logo found. Upload an authorized image or save the website.");
    })}>Find logo</button>
    {choices.map(choice => <label key={choice.source} className="gd-brand-choice"><input type="radio" name="artwork" checked={artwork === choice}
      onChange={() => {setArtwork(choice); setRemove(false);}} /><img width="72" height="32" alt="" src={"data:"+choice.mime+";base64,"+choice.base64}/>{choice.source}</label>)}
    <div>Storefront preview</div><BrandPill name={brand.name} logo={preview} />
    <label>Upload logo instead<input type="file" accept="image/jpeg,image/png,image/webp,image/svg+xml" onChange={e => upload(e.target.files[0])}/></label>
    {preview && <button type="button" onClick={() => {setArtwork(null);setRemove(true);}}>Remove logo</button>}
    <small>Save only artwork GymDrobe has permission to display.</small>
    <div className="gd-brand-actions"><button type="button" onClick={() => run(async () => {
      await changeBrandLogo(encodeURIComponent(brand.key)+"/save",token,{ website, artwork, remove, revision:brand.revision }); onSaved();
    })}>Save brand</button><button type="button" onClick={onClose}>Cancel</button></div>
    <p role="status">{busy ? "Working…" : message}</p>
  </fieldset>;
}
export default function AdminBrandLogos() {
  const {token} = useAuth();
  const [rows,setRows] = useState([]), [query,setQuery] = useState(""), [missing,setMissing] = useState(false);
  const [brand,setBrand] = useState(null), [version,setVersion] = useState(0), [message,setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    getAdminBrands(token,controller.signal).then(data => {if (!controller.signal.aborted) setRows(data);})
      .catch(err => {if (!controller.signal.aborted) setMessage(err.message);});
    return () => controller.abort();
  },[token,version]);
  return <section className="page gd-brand-admin"><Link to="/admin">Admin overview</Link><div className="gd-brand-actions"><h1>Brands</h1><Link className="text-link" to="/admin/automatic-brand-importer">AI Brand Importer</Link><Link className="text-link" to="/admin/brands/inventory">Inventory Sync</Link><Link className="text-link" to="/admin/brands/pricing">Pricing Automation</Link></div>
    {brand ? <Editor brand={brand} token={token} onClose={() => setBrand(null)} onSaved={() => {setRows([]);setBrand(null);setVersion(v=>v+1);setMessage("Brand saved.");}}/> : <>
      <label>Search brands<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <label><input type="checkbox" checked={missing} onChange={e=>setMissing(e.target.checked)}/> Missing logos</label>
      <p role="status">{message}</p>
      {rows.filter(r=>r.name.toLowerCase().includes(query.toLowerCase()) && (!missing || !r.logoPath)).map(row=>
        <button type="button" key={row.key} onClick={()=>setBrand(row)}><BrandPill name={row.name} logo={row.logoPath && brandLogoUrl(row.logoPath)}/>
          <span>{row.name} · {row.count} visible · {row.logoPath ? "Approved" : "Missing logo"}{row.toReview?.length > 0 && " · Review catalogue (" + row.toReview.length + ")"}{row.ambiguous && " · Review spelling"}<small>{row.website}</small></span></button>)}
    </>}</section>;
}
