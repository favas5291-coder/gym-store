import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, Search } from "lucide-react";
import { SHOP_DEPARTMENTS, productDepartment } from "../utils/catalog.js";
import { brandFilterPath, brandInitial, catalogueBrands, directoryRows } from "../utils/brandIdentity.js";
import { collectionPathForCategory } from "../utils/storefrontCollections.js";
import { brandStorePath } from "../utils/promotions.js";
import { brandLogoUrl, getBrandLogos } from "../services/productApi.js";
import BrandPill from "./BrandPill.jsx";
import { ProductImage } from "./StorefrontShared.jsx";

const labels = { BAG: "Gym bags", SNEAKERS: "Sneakers", "Compression T-shirt": "Compression T-shirts" };
const categoryPath = (value, browse) => collectionPathForCategory(value) ||
  "/shop?" + new URLSearchParams(browse ? { search: value } : { category: value });

function groupCategories(products) {
  const groups = new Map([...SHOP_DEPARTMENTS, { id: "", title: "More" }]
    .map(({ id, title }) => [id, { id: id || "more", title, items: new Map() }]));
  for (const product of products) {
    const name = typeof product?.category === "string" ? product.category.trim() : "";
    if (!name || product.isActive === false) continue;
    const group = groups.get(productDepartment(product));
    if (!group.items.has(name)) group.items.set(name, product);
  }
  return [...groups.values()].filter(group => group.items.size);
}

function BrandTiles({ products, browse }) {
  const [remote, setRemote] = useState(null);
  const [term, setTerm] = useState("");
  const [letter, setLetter] = useState("");
  const [order, setOrder] = useState("alpha");
  useEffect(() => {
    if (browse) return;
    const controller = new AbortController();
    getBrandLogos({ signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted) setRemote(rows); })
      .catch(() => { /* The public catalogue still supplies the brand names. */ });
    return () => controller.abort();
  }, [browse]);

  const brands = useMemo(() => remote?.length ? remote : catalogueBrands(products), [remote, products]);
  const rows = directoryRows(brands, term, letter, order);
  const letters = [...new Set(brands.map(row => brandInitial(row.name)))].sort();
  const filters = [["alpha", "All brands"]];
  if (brands.some(row => row.reviews > 0)) filters.push(["popular", "Top brands"]);
  if (brands.some(row => row.since)) filters.push(["recent", "New brands"]);
  return <div className="market-directory-body">
    <div className="market-rail" role="group" aria-label="Brand filters">
      {filters.map(([key, name]) => <button type="button" key={key}
        aria-pressed={order === key && !letter} onClick={() => { setLetter(""); setOrder(key); }}>{name}</button>)}
      {letters.map(key => <button type="button" key={key} aria-pressed={letter === key}
        onClick={() => { setOrder("alpha"); setLetter(key); }}>{key}</button>)}
    </div>
    <div className="market-panel">
      <label className="market-find"><Search size={16} aria-hidden />
        <input type="search" aria-label="Find a brand" placeholder="Find a brand" maxLength={100}
          value={term} onChange={event => { setTerm(event.target.value); setLetter(""); }} />
      </label>
      <div className="market-tiles market-brand-tiles">
        {rows.map(({ key, name, logoPath }) => <Link key={key} aria-label={name}
          to={browse || brandStorePath(name) === "/brands" ? brandFilterPath(name) : brandStorePath(name)}>
          <BrandPill name={name} logo={logoPath && brandLogoUrl(logoPath)} />
        </Link>)}
      </div>
      {!rows.length && <p role="status">No matching brands.</p>}
      <Link to="/brands">Visit the brand directory <ChevronRight size={15} aria-hidden /></Link>
    </div>
  </div>;
}

// Keep the selected department in history so Back restores the same shelf.
// Browse-only items are only used for names, thumbnails and navigation.
export function ShopDirectory({ products = [], browse = false }) {
  const [params, setParams] = useSearchParams();
  const brands = params.get("view") === "brands";
  const groups = useMemo(() => groupCategories(products), [products]);
  const current = groups.find(group => group.id === params.get("section")) || groups[0];
  function update(name, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true, preventScrollReset: true });
  }
  return <section className="market-directory" aria-label="Shop directory">
    <div className="market-switch" role="group" aria-label="Shop by">
      <button type="button" aria-pressed={!brands} onClick={() => update("view", "")}>Categories</button>
      <button type="button" aria-pressed={brands} onClick={() => update("view", "brands")}>Brands</button>
    </div>
    {brands ? <BrandTiles products={products} browse={browse} /> : current ? (
      <div className="market-directory-body">
        <div className="market-rail" role="group" aria-label="Departments">
          {groups.map(group => <button type="button" key={group.id} aria-pressed={current.id === group.id}
            onClick={() => update("section", group.id)}>{group.title}</button>)}
        </div>
        <div className="market-panel" key={current.id}>
          <Link to={!browse && current.id !== "more" ? "/shop?department=" + current.id : "/shop"}>
            {!browse && current.id !== "more" ? "View all " + current.title.toLowerCase() : "View all products"}
            <ChevronRight size={15} aria-hidden />
          </Link>
          <div className="market-tiles">
            {[...current.items].map(([name, product]) => <Link key={name} to={categoryPath(name, browse)}>
              <span className="market-photo">
                {browse ? <img alt="" src={product.image} loading="lazy" decoding="async" referrerPolicy="no-referrer"
                  onError={event => { event.currentTarget.hidden = true; }} /> :
                  <ProductImage decorative product={product} sizes="(max-width:600px) 23vw, 145px" />}
              </span>
              {Object.hasOwn(labels, name) ? labels[name] : name}
            </Link>)}
          </div>
        </div>
      </div>
    ) : <Link to="/shop">Browse the catalogue</Link>}
  </section>;
}
