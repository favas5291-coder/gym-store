import { productPhotoAttributes } from "../utils/responsiveProductImage.js";
import { memo, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, ImageOff, RefreshCw } from "lucide-react";
import { helpContent } from "../pages/helpContent.js";
import "./OutageDirectory.css";
import HomeEditorial from "./HomeEditorial.jsx";
import BrowseHeader from "./BrowseHeader.jsx";
import { ShopDirectory } from "./MarketDirectory.jsx";

const CampaignFilm = lazy(() => import("./CampaignFilm.jsx"));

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

const Photo = memo(function Photo({ item, large = false, priority = false }) {
  const [fallback, setFallback] = useState(false);
  const [failed, setFailed] = useState(false);
  const sizes = large ? "(max-width: 680px) min(92vw, 380px), 450px" :
    "(max-width: 680px) 45vw, (max-width: 900px) 30vw, min(23vw, 340px)";
  const photo = fallback || !item.image ? {src: item.image} : productPhotoAttributes(item.image, sizes);
  return (
    <div className="od-photo">
      {failed || !item.image ? (
        <span><ImageOff size={22} aria-hidden /> Photo unavailable</span>
      ) : (
        <img {...photo} key={fallback ? "original" : "responsive"} alt={large ? item.name : ""}
          loading={large || priority ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer"
          fetchPriority={large || priority ? "high" : "auto"}
          onError={() => photo.srcSet && !fallback ? setFallback(true) : setFailed(true)} />
      )}
    </div>
  );
});

function Product({ item }) {
  const { state } = useLocation();
  const back = /^\/(?:shop|search|collections\/[a-z-]+)?(?:\?|$)/.test(state?.directoryPath)
    ? state.directoryPath : "/shop";
  return (
    <>
      <Link className="od-back" to={back} state={{limit:state?.limit}}>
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

function Catalogue({ items, path, brands, historyPoint }) {
  const [params] = useSearchParams();
  const collection = collections.find(row => row.path === path);
  const filter = path === "/shop" || path === "/search";
  const search = params.get("search") || params.get("q") || "";
  const brand = filter ? params.get("brand") || params.get("brandKey") || "" : "";
  const { state, search: suffix } = useLocation();
  const last = historyPoint.current;
  const restored = last?.path === path + suffix ? last.limit : state?.limit;
  const [limit, setLimit] = useState(() => Math.max(24,
    Math.min(items.length, Number.isSafeInteger(restored) ? restored : 24)));
  const terms = search.toLowerCase().trim().split(/\s+/);
  const active = brands.find(name => name.toLowerCase() === brand.toLowerCase());
  const matches = items.filter(item => {
    if (collection && item.category !== collection.category) return false;
    if (brand && item.brand !== active) return false;
    const text = [item.name, item.brand, item.category, collection?.label].join(" ").toLowerCase();
    return terms.every(term => text.includes(term) || (term.length > 2 && term.endsWith("s") && text.includes(term.slice(0, -1))));
  });

  const results = collection || search ? matches : leadWithVariety(matches);

  const sentinel = useRef(null);
  const hasMore = matches.length > limit;
  useEffect(() => {
    if (!hasMore || !sentinel.current || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        setLimit(n => n + 24);
      }
    }, { rootMargin: "200px" });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [hasMore, limit]);

  return (
    <>
      <div className="od-intro">
        <h1>{active || collection?.label || "Explore the catalogue"}</h1>
      </div>
      <nav className="od-filters" aria-label="Collections">
        <Link to="/shop" aria-current={!brand && !collection && !search ? "page" : undefined}>All products</Link>
        {collections.map(row => (
          <Link key={row.path} to={row.path} aria-current={row === collection ? "page" : undefined}>{row.label}</Link>
        ))}
      </nav>
      <p role="status" className="od-count">{matches.length} saved {matches.length === 1 ? "product" : "products"} · Prices and availability temporarily unavailable</p>
      <div className="od-grid">
        {results.slice(0, limit).map((item, index) => (
          <Link key={item.id} to={"/product/" + item.id}
            onClick={() => { historyPoint.current = {path: path + suffix, top: window.scrollY, limit}; }}
            state={{ directoryPath: path + suffix, limit }}>
            <Photo item={item} priority={index < 2} />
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
        <button ref={sentinel} className="od-more" type="button" onClick={() => setLimit(n => n + 24)}>Show more products</button>
      )}
    </>
  );
}

function BrowseHome({ items, brands }) {
  if (!items.length) return <>
    <HomeEditorial browse />
    <section className="od-shelf">
      <p role="status">Saved products couldn’t load. <a href="/">Retry catalogue</a></p>
    </section>
  </>;
  const highlights = leadWithVariety(items).slice(0, 8);
  return <>
    <HomeEditorial browse />
    <section className="od-shelf">
      <div className="od-intro"><h2>Explore brands</h2><Link to="/brands">View all</Link></div>
      <div className="od-logos">
        {brands.slice(0, 10).map(brand => <Link key={brand} to={"/shop?brand=" + encodeURIComponent(brand)}>{brand}</Link>)}
      </div>
      <div className="od-intro"><h2>Explore training gear</h2><Link to="/shop">View all</Link></div>
      <p className="od-count">Saved previews · Prices and availability temporarily unavailable</p>
      <div className="od-grid">{highlights.map(item => (
        <Link key={item.id} to={"/product/" + item.id} state={{ directoryPath: "/" }}>
          <Photo item={item} /><span className="od-brand">{item.brand}</span>
          <strong>{item.name}</strong>
        </Link>))}
      </div>
    </section>
  </>;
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
  const { pathname, search, state } = useLocation();
  const historyPoint = useRef(null);
  const path = pathname.replace(/\/+$/, "") || "/";
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Retain the query while reading a result. The existing header remains
  // mounted across both routes, including the first paint of a Back action.
  const priorQuery = path.startsWith("/product/") && typeof state?.directoryPath === "string" ?
    new URLSearchParams(state.directoryPath.split("?")[1]).get("search") : "";
  const query = params.get("search") || params.get("q") || priorQuery || "";
  const onSearch = value => {
    const next = new URLSearchParams();
    if (value) next.set("search", value.slice(0, 100));
    if (path === "/shop" && params.has("brand")) next.set("brand", params.get("brand"));
    navigate("/shop" + (next.size ? "?" + next : ""), { replace: path === "/shop" });
  };
  const brands = [...new Set(items.map(row => row.brand).filter(Boolean))].sort();
  const product = path.startsWith("/product/");
  const item = product && items.find(row => "/product/" + row.id === path ||
    (row.slug && "/product/" + row.slug === path));
  const listing = ["/", "/shop", "/categories", "/search"].includes(path) ||
    collections.some(row => row.path === path);
  const paused = ["/checkout", "/cart"].includes(path) ? "Ordering is paused" : "Service temporarily paused";
  const directory = path === "/brands";
  const title = path === "/" ? "Training gear and activewear" : product ? item?.name || "Preview unavailable" : directory ? "Brands" :
    path === "/play" ? "GymDrobe Play" : path === "/find-gear" ? "Find gear" : path === "/help" ? "Help" : listing ? collections.find(row => row.path === path)?.label || "Catalogue" : paused;

  useEffect(() => { document.title = title + " | GymDrobe"; }, [title]);
  useLayoutEffect(() => {
    const last = historyPoint.current;
    const matches = last?.path === path + search;
    window.scrollTo({ top: matches ? last.top : 0, behavior: "instant" });
    if (!path.startsWith("/product/")) historyPoint.current = null;
  }, [path, search]);

  return (
    <div className="od-root" data-outage-directory="">
      <div className="od-banner">
        <span role="status">Browse only · Ordering is temporarily paused</span>
        <button type="button" onClick={onRetry} disabled={checking}>
          <RefreshCw size={14} aria-hidden /> {checking ? "Checking…" : "Retry"}
        </button>
      </div>
      <BrowseHeader products={items} query={query} onSearch={onSearch} />
      <main className={path === "/" ? "od-home" : undefined}>
        {path === "/" ? <BrowseHome items={items} brands={brands} /> :
         path === "/categories" ? <ShopDirectory products={items} browse /> :
         path === "/play" ? <section className="gd-play">
           <h1>GymDrobe <em>Play</em></h1>
           <Suspense fallback={<p role="status">Loading film…</p>}><CampaignFilm /></Suspense>
         </section> : path === "/find-gear" ? <section className="od-help">
           <h1>Find your gear</h1>
           <p>Use the search above to browse saved products. Budget and size matching will return with live prices and stock.</p>
           <Link to="/categories">Shop by category</Link>
         </section> : product ? <Product item={item} /> : directory ? (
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
          <Catalogue key={path + search} path={path} items={items} brands={brands} historyPoint={historyPoint} />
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
