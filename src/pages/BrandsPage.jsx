import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Search } from "lucide-react";
import { brandStorePath } from "../utils/promotions.js";
import BrandPromotion from "../components/BrandPromotion.jsx";
import BrandPill from "../components/BrandPill.jsx";
import { brandLogoUrl, getBrandLogos } from "../services/productApi.js";
import { brandKey, brandInitial, brandFilterPath, directoryRows } from "../utils/brandIdentity.js";
import "./BrandsPage.css";

export default function BrandsPage() {
  const [brands, setBrands] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("alpha");
  const [initial, setInitial] = useState("");
  const [followed, setFollowed] = useState([]);
  useEffect(() => {
    try { setFollowed((brands || []).filter(row =>
      localStorage.getItem("gymdrobe.followed-brand." + brandKey(row.name)) === "1")); }
    catch { setFollowed([]); }
  }, [brands]);

  useEffect(() => {
    const controller = new AbortController();
    getBrandLogos({ signal: controller.signal }).then(rows => {
      if (!controller.signal.aborted) setBrands(rows);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [attempt]);

  const results = directoryRows(order === "following" ? followed : brands || [], query, initial, order);
  const initials = [...new Set(brands?.map(row => brandInitial(row.name)))].sort();
  return <>
    {!query && !initial && order === "alpha" && <BrandPromotion placement="brand" />}
    <section className="brand-directory" aria-labelledby="brand-directory-title">
    <header>
      <h1 id="brand-directory-title">Shop by brand</h1>
      <label>
        <Search size={19} aria-hidden/>
        <input type="search" value={query} aria-label="Search brands" placeholder="Search brands"
          onChange={event => {setQuery(event.target.value);setInitial("");}}/>
      </label>
    </header>
    {error ? <p role="alert">Couldn’t load the directory. <button onClick={() => {setError(false);setAttempt(attempt + 1);}}>Try again</button></p>
      : !brands ? <p role="status">Loading brands…</p> : <>
      <div className="brand-sections" role="group" aria-label="Browse brands">
        {[["alpha","All brands"],["popular","Popular"],["recent","Recently added"],["following","Following"]].map(([id, label]) =>
          <button key={id} aria-pressed={order === id} onClick={() => {setOrder(id);setInitial("");}}>{label}</button>)}
      </div>
      {order === "alpha" && <div role="group" aria-label="Filter by first letter" className="brand-initials">
        {["", ...initials].map(letter => <button key={letter} aria-pressed={initial === letter}
          onClick={() => setInitial(letter)}>{letter || "All"}</button>)}
      </div>}
      <p role="status">{results.length} {results.length === 1 ? "brand" : "brands"}
        {order === "popular" && " · Ranked by customer review count"}
        {order === "recent" && " · Newest collections first"}</p>
      {!results.length && <p>{!brands.length ? "No brand collections yet." :
        order === "following" && !followed.length ? "Follow brands from their stores on this device." :
        order === "popular" && !query ? "Popular brands will appear as customers leave reviews." : "No matching brands."}
        {brands.length > 0 && <button onClick={() => {setQuery("");setOrder("alpha");setInitial("");}}>Show all brands</button>}</p>}
      <ul>
        {results.map(row => <li key={row.key}>
          <Link to={brandFilterPath(row.name)}>
            <span aria-hidden="true"><BrandPill name={row.name} logo={row.logoPath && brandLogoUrl(row.logoPath)}/></span>
            <strong>{row.name}<ArrowUpRight size={17} aria-hidden/></strong>
            {Number.isInteger(row.count) && Number.isInteger(row.available) &&
              <small>{row.count} {row.count === 1 ? "product" : "products"} · {row.available} available</small>}
          </Link>
          {brandStorePath(row.name) !== "/brands" && <Link className="gd-store-entry" to={brandStorePath(row.name)}>
            Visit store <ArrowUpRight size={15} aria-hidden/>
          </Link>}
        </li>)}
      </ul>
    </>}
    <Link className="gd-promo-store-link" to="/account/partnerships">Promote your brand on GymDrobe <ArrowUpRight size={17} aria-hidden/></Link>
  </section></>;
}
