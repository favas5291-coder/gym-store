import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, ImageOff, RefreshCw, Search } from "lucide-react";
import { helpContent } from "../pages/helpContent.js";
import "./OutageDirectory.css";

// Saved navigation metadata only. Never send these rows to the live store or bag.
const collections = [
  { path: "/collections/compression-t-shirts", label: "Compression T-shirts", category: "Compression T-shirt" },
  { path: "/collections/gym-joggers", label: "Gym joggers", category: "Joggers" },
  { path: "/collections/gym-bags", label: "Gym bags", category: "BAG" },
];

// Show the range of saved product types before repeating colour variants.
function leadWithVariety(items) {
  const lead = new Set();
  for (const { category } of collections) {
    const item = items.find(row => row.category === category);
    if (item) lead.add(item);
  }
  for (const type of [/leggings/i, /hoodie/i, /shorts/i, /cap\b/i, /tank/i]) {
    const item = items.find(row => type.test(row.name) && !lead.has(row));
    if (item) lead.add(item);
  }
  return [...lead, ...items.filter(row => !lead.has(row))];
}

function Photo({ item, large = false }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="od-photo">
      {failed || !item.image ? (
        <span><ImageOff size={22} aria-hidden /> Photo unavailable</span>
      ) : (
        <img src={item.image} alt={large ? item.name : ""}
          loading={large ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer"
          onError={() => setFailed(true)} />
      )}
    </div>
  );
}

function Product({ item }) {
  const { state } = useLocation();
  const back = /^\/(?:shop|search|collections\/[a-z-]+)?(?:\?|$)/.test(state?.directoryPath)
    ? state.directoryPath : "/shop";
  return (
    <>
      <Link className="od-back" to={back}>
        <ArrowLeft size={17} aria-hidden /> Back to catalogue
      </Link>
      {item ? (
        <div className="od-detail">
          <Photo key={item.id} item={item} large />
          <div>
            <p className="od-brand">{item.brand}</p>
            <h1>{item.name}</h1>
            <p>This is a saved product preview. Prices, sizes and availability will return when the store reconnects.</p>
            {item.brand && <Link to={"/shop?brand=" + encodeURIComponent(item.brand)}>
              Explore {item.brand} <ArrowUpRight size={17} aria-hidden />
            </Link>}
          </div>
        </div>
      ) : (
        <div className="od-empty">
          <h1>Preview unavailable</h1>
          <p>This item isn’t in the saved catalogue. Please check again when the store reconnects.</p>
        </div>
      )}
    </>
  );
}

function Catalogue({ items, path, brands }) {
  const [params, setParams] = useSearchParams();
  const collection = collections.find(row => row.path === path);
  const filter = path === "/shop" || path === "/search";
  const search = params.get("search") || params.get("q") || "";
  const brand = filter ? params.get("brand") || params.get("brandKey") || "" : "";
  const [limit, setLimit] = useState(24);
  const terms = search.toLowerCase().trim().split(/\s+/);
  const active = brands.find(name => name.toLowerCase() === brand.toLowerCase());
  const matches = items.filter(item => {
    if (collection && item.category !== collection.category) return false;
    if (brand && item.brand !== active) return false;
    const text = [item.name, item.brand, item.category, collection?.label].join(" ").toLowerCase();
    return terms.every(term => text.includes(term) || (term.length > 2 && term.endsWith("s") && text.includes(term.slice(0, -1))));
  });

  const results = collection || search ? matches : leadWithVariety(matches);

  function updateSearch(input) {
    setLimit(24);
    const next = new URLSearchParams();
    if (brand) next.set("brand", brand);
    if (input) next.set("search", input);
    setParams(next, { replace: true });
  }

  return (
    <>
      <div className="od-intro">
        <h1>{active || collection?.label || "Explore the catalogue"}</h1>
        <label className="od-search">
          <Search size={19} aria-hidden />
          <input type="search" value={search} onChange={event => updateSearch(event.target.value)}
            aria-label="Search products" placeholder="Search products and brands" maxLength={100} />
        </label>
      </div>
      <nav className="od-filters" aria-label="Collections">
        <Link to="/shop" aria-current={!brand && !collection && !search ? "page" : undefined}>All products</Link>
        {collections.map(row => (
          <Link key={row.path} to={row.path} aria-current={row === collection ? "page" : undefined}>{row.label}</Link>
        ))}
      </nav>
      <p role="status" className="od-count">{matches.length} saved {matches.length === 1 ? "product" : "products"} · Prices and availability temporarily unavailable</p>
      <div className="od-grid">
        {results.slice(0, limit).map(item => (
          <Link key={item.id} to={"/product/" + item.id}
            state={{ directoryPath: path + (params.size ? "?" + params : "") }}>
            <Photo item={item} />
            <span className="od-brand">{item.brand}</span>
            <strong>{item.name}</strong>
          </Link>
        ))}
      </div>
      {!matches.length && (
        <div className="od-empty">
          <h2>No matching previews</h2>
          <p>Try another search or browse all saved products.</p>
          <Link to="/shop">Show all products</Link>
        </div>
      )}
      {matches.length > limit && (
        <button className="od-more" type="button" onClick={() => setLimit(n => n + 24)}>Show more products</button>
      )}
    </>
  );
}

function Help() {
  const { guides } = helpContent("en");
  return (
    <section className="od-help">
      <h1>Help</h1>
      <p>Store services are temporarily paused. You can use these guides once the store reconnects.</p>
      {guides.map(({ id, question, answer }) => (
        <details key={id}><summary>{question}</summary><p>{answer}</p></details>
      ))}
      <a href="/shipping-and-returns.html">Shipping and returns</a>
    </section>
  );
}

export default function OutageDirectory({ items, onRetry, checking }) {
  const { pathname } = useLocation();
  const path = pathname.replace(/\/+$/, "") || "/";
  const brands = [...new Set(items.map(row => row.brand).filter(Boolean))].sort();
  const product = path.startsWith("/product/");
  const item = product && items.find(row => "/product/" + row.id === path ||
    (row.slug && "/product/" + row.slug === path));
  const listing = ["/", "/shop", "/categories", "/search"].includes(path) ||
    collections.some(row => row.path === path);
  const paused = ["/checkout", "/cart"].includes(path) ? "Ordering is paused" : "Service temporarily paused";
  const directory = path === "/brands";
  const title = product ? item?.name || "Preview unavailable" : directory ? "Brands" :
    path === "/help" ? "Help" : listing ? collections.find(row => row.path === path)?.label || "Catalogue" : paused;

  useEffect(() => {
    document.title = title + " | GymDrobe";
    window.scrollTo(0, 0);
  }, [path, title]);

  return (
    <div className="od-root" data-outage-directory="">
      <div className="od-banner">
        <span role="status">{checking ? "Checking the live store…" : "Browse only · Ordering is temporarily paused"}</span>
        <button type="button" onClick={onRetry} disabled={checking}>
          <RefreshCw size={14} aria-hidden /> Retry
        </button>
      </div>
      <header>
        <Link to="/"><img src="/brand/gymdrobe-wordmark-green.webp" width="720" height="134" alt="GymDrobe" /></Link>
        <nav aria-label="Main">
          <Link to="/shop">Catalogue</Link>
          <Link to="/brands">Brands</Link>
        </nav>
      </header>
      <main>
        {product ? <Product item={item} /> : directory ? (
          <>
            <h1>Explore by brand</h1>
            <div className="od-brands">
              {brands.map(name => (
                <Link key={name} to={"/shop?brand=" + encodeURIComponent(name)}>
                  {name} <ArrowUpRight size={22} aria-hidden />
                </Link>
              ))}
            </div>
            {!brands.length && <p>Brand previews are temporarily unavailable.</p>}
          </>
        ) : path === "/help" ? <Help /> : listing ? (
          <Catalogue key={path} path={path} items={items} brands={brands} />
        ) : (
          <div className="od-empty">
            <h1>{paused}</h1>
            <p>Please try again when the store reconnects. You can still explore the saved catalogue.</p>
            <Link to="/shop">Browse products</Link>
          </div>
        )}
      </main>
      <footer>
        <a href="/help">Help</a>
        <a href="/about.html">About GymDrobe</a>
        <a href="/shipping-and-returns.html">Shipping and returns</a>
      </footer>
    </div>
  );
}
