import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import { Bookmark, Search, Share2 } from "lucide-react";
import BrandPromotion from "../components/BrandPromotion.jsx";
import BrandPill from "../components/BrandPill.jsx";
import ProductSection from "../components/ProductSection.jsx";
import { brandKey } from "../utils/brandIdentity.js";
import { brandStorePath } from "../utils/promotions.js";
import { getBrandLogos, brandLogoUrl } from "../services/productApi.js";
import "./BrandStorePage.css";

function Store({ row }) {
  const [params, setParams] = useSearchParams();
  const storageKey = "gymdrobe.followed-brand." + brandKey(row.name);
  const [following, setFollowing] = useState(() => {
    try { return localStorage.getItem(storageKey) === "1"; } catch { return false; }
  });
  const [status, setStatus] = useState("");
  function follow() {
    try {
      if (following) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, "1");
      setFollowing(!following);
      setStatus(following ? "Removed from followed brands" : "Following on this device");
    } catch { setStatus("Can’t save this choice on this device."); }
  }
  async function share() {
    const url = new URL(brandStorePath(row.name), "https://www.gymdrobe.com").href;
    try {
      if (navigator.share) await navigator.share({ title: row.name + " | GymDrobe", url });
      else {
        await navigator.clipboard.writeText(url);
        setStatus("Store link copied");
      }
    } catch (error) { if (error.name !== "AbortError") setStatus(url); }
  }
  function search(event) {
    event.preventDefault();
    const term = new FormData(event.currentTarget).get("term").trim();
    setParams(term ? { search: term } : {});
  }
  return <>
    <header className="gd-brand-store">
      <div className="gd-store-identity">
        <div aria-hidden><BrandPill name={row.name} logo={row.logoPath && brandLogoUrl(row.logoPath)} /></div>
        <div>
          <Link to="/brands">All brands</Link>
          <h1>{row.name}</h1>
        </div>
      </div>
      <div className="gd-store-controls">
        <div>
          <button type="button" onClick={follow} aria-pressed={following}>
            <Bookmark size={18} aria-hidden/>{following ? "Following" : "Follow on device"}
          </button>
          <button type="button" onClick={share}><Share2 size={17} aria-hidden/>Share</button>
        </div>
        {status && <span role="status">{status}</span>}
        <form role="search" onSubmit={search}>
          <input type="search" name="term" key={params.get("search") || ""}
            defaultValue={params.get("search") || ""} maxLength={80}
            placeholder={"Search " + row.name} aria-label={"Search " + row.name} />
          <button aria-label="Search this store"><Search size={20} aria-hidden/></button>
        </form>
      </div>
    </header>
    {!params.size && <BrandPromotion placement="brand" brand={row.name}/>}
    <ProductSection storefrontBrand={row.name}/>
  </>;
}

export default function BrandStorePage() {
  const { brand } = useParams();
  const { pathname, search } = useLocation();
  const [directory, setDirectory] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    getBrandLogos({ signal: controller.signal }).then(rows => {
      if (!controller.signal.aborted) setDirectory(rows);
    }).catch(() => { if (!controller.signal.aborted) setDirectory(false); });
    return () => controller.abort();
  }, [attempt]);
  if (directory === null) return <p className="gd-promo-shell" role="status">Loading store…</p>;
  const row = directory && directory.find(entry => brandKey(entry.name) === brandKey(brand));
  if (!row) return <div className="gd-promo-shell">
    <h1>{directory ? "We couldn’t find this store" : "We couldn’t load this store"}</h1>
    {!directory && <button className="button" onClick={() => { setDirectory(null); setAttempt(n => n + 1); }}>Try again</button>}
    <Link className="gd-promo-cta" to="/brands">Explore all brands</Link>
  </div>;
  const canonical = brandStorePath(row.name);
  if (pathname !== canonical) return <Navigate to={canonical + search} replace/>;
  return <Store key={row.name} row={row} />;
}
