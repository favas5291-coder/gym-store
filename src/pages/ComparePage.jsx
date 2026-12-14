import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeftRight, Bookmark, Check, Plus, Share2, X } from "lucide-react";
import { useShoppingTools } from "../context/ShoppingToolsContext.jsx";
import { useCatalog } from "../context/CatalogContext.jsx";
import { useStore } from "../context/StoreContext.jsx";
import { readStorage, writeStorage } from "../utils/storage.js";
import { getReviews } from "../services/reviewApi.js";
import { activityChoices, comparisonOffer, comparisonRows, recommend, shortlist } from "../utils/comparison.js";
import { ProductImage, productPath } from "../components/StorefrontShared.jsx";
import { useDeadline } from "../components/BrandPrice.jsx";
import ProductOptions from "../components/QuickAddOptions.jsx";
import Modal from "../components/Modal.jsx";
import "./ComparePage.css";

function Picker({ products, ids, pick, close, replacing }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(10);
  const words = query.trim().toLowerCase().split(/\s+/);
  const results = products.filter(p => {
    if (ids.includes(p.id) || p.brandNeedsReview || !p.name) return false;
    const search = [p.brand, p.name, p.category].join(" ").toLowerCase();
    return words.every(word => search.includes(word));
  });
  return (
    <Modal title={replacing ? "Replace product" : "Add to comparison"} onClose={close}>
      <div className="gd-picker">
        <label>Find a product or brand
          <input type="search" value={query} onChange={event => {
            setQuery(event.target.value);
            setLimit(10);
          }} />
        </label>
        {results.slice(0,limit).map(product => (
          <button type="button" key={product.id} onClick={() => pick(product.id)}>
            <ProductImage product={product} />
            <span><small>{product.brand}</small>{product.name}</span>
            <Plus size={18} aria-hidden="true" />
          </button>
        ))}
        {!results.length && <p role="status">No additional products match this search.</p>}
        {limit < results.length && <button type="button" onClick={() => setLimit(limit + 10)}>Show more</button>}
      </div>
    </Modal>
  );
}

function ChoiceGuide({ products, compareIds, toggleCompare, ready }) {
  const [prefs, setPrefs] = useState(null);
  const result = useRef(null);
  useEffect(() => {
    if (prefs) result.current?.scrollIntoView({block:"start"});
  }, [prefs]);
  const options = useMemo(() => {
    const unique = values => [...new Set(values.filter(Boolean))].sort((a,b) => a.localeCompare(b));
    return {
      brand: unique(products.filter(p => !p.brandNeedsReview).map(p => p.brand)),
      color: unique(products.flatMap(p => p.colors || [])),
      size: unique(products.flatMap(p => p.sizes || [])),
    };
  }, [products]);
  const matches = useMemo(() => prefs ? recommend(products, prefs) : [], [products, prefs]);
  return (
    <section className="gd-guide">
      <h1>Help Me Choose</h1>
      <p>Find gear you can buy today. Choose as many preferences as you like.</p>
      <form onSubmit={event => {
        event.preventDefault();
        if (ready) setPrefs(Object.fromEntries(new FormData(event.currentTarget)));
      }} onChange={() => setPrefs(null)}>
        <fieldset>
          <legend>What are you shopping for?</legend>
          {["Any activity", ...activityChoices].map((label,index) => (
            <label className="gd-activity" key={label}>
              <input type="radio" name="activity" value={index ? label : ""} defaultChecked={!index} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <div className="gd-guide-inputs">
          <label>Maximum price (₹)<input name="budget" type="number" inputMode="numeric" placeholder="Any budget" min="1" /></label>
          {Object.entries(options).map(([key, values]) => (
            <label key={key}>{({brand:"Brand",color:"Colour",size:"Size"})[key]}
              <select name={key} disabled={!ready}><option value="">Any</option>{values.map(item => <option key={item}>{item}</option>)}</select>
            </label>
          ))}
          <label>Fit<input name="fit" placeholder="e.g. slim" maxLength={48} /></label>
          <label>Material<input name="material" placeholder="e.g. cotton" maxLength={48} /></label>
          <label>Product or feature<input name="features" placeholder="e.g. zip pocket" maxLength={80} /></label>
        </div>
        <label className="gd-check"><input type="checkbox" name="reviewed" /> 4 ★ and above from verified GymDrobe buyers</label>
        {!ready && <p role="status">Loading live options…</p>}
        <button type="submit" className="gd-primary" disabled={!ready}>Find my matches</button>
      </form>
      {prefs && <div className="gd-guide-results" ref={result} aria-live="polite">
        {!matches.length ? <p>No in-stock choices match all your preferences. Try removing one filter.</p> :
          <><h2>Recommended for you</h2><p>Up to six matches, sorted by verified buyer rating and then by price.</p></>}
        <div className="gd-picks">
          {matches.map(({ product, offer, reasons }) => {
            const selected = compareIds.includes(product.id);
            return <article key={product.id}>
              <Link to={productPath(product.id, offer)}>
                <ProductImage product={{...product, selectedColor: offer.selectedColor}} />
                <small>{product.brand}</small><h3>{product.name}</h3>
              </Link>
              <strong>{offer.label}</strong>
              <ul>{reasons.map(reason => <li key={reason}><Check size={16} aria-hidden="true" />{reason}</li>)}</ul>
              <Link className="gd-primary" to={productPath(product.id, offer)}>View product</Link>
              <button aria-pressed={selected} onClick={() => toggleCompare(product)}>{selected ? "Remove from comparison" : "+ Compare"}</button>
            </article>;
          })}
        </div>
        {compareIds.length > 0 && <Link to="/compare" className="gd-primary">Compare now ({compareIds.length})</Link>}
      </div>}
    </section>
  );
}

function Comparison({ products, onRemove, onReplace }) {
  const [differences, setDifferences] = useState(false);
  const [quick, setQuick] = useState(null);
  const [brandReviews, setBrandReviews] = useState({});
  const ids = products.map(p => p.id).join(",");
  useEffect(() => {
    const controller = new AbortController();
    for (const id of ids.split(",").filter(Boolean)) {
      getReviews(id, controller.signal).then(({brand}) => {
        if (brand?.source && !controller.signal.aborted)
          setBrandReviews(previous => ({ ...previous, [id]: { source: brand.source, count: brand.count, rating: brand.rating } }));
      }).catch(() => { /* The public catalogue still contains the native reviews. */ });
    }
    return () => controller.abort();
  }, [ids]);
  const offers = products.map(product => comparisonOffer(product));
  const now = Date.now();
  const expiries = products.flatMap((product,index) => [
    product.previewStatus?.retailUntil, product.previewStatus?.expires, offers[index]?.until,
  ]).filter(expiry => expiry > now);
  useDeadline(Math.min(...expiries));
  const rows = comparisonRows(products, offers, brandReviews);
  const eligible = offers.filter(offer => offer?.available);
  const lowest = eligible.length > 1 ? Math.min(...eligible.map(offer => offer.price)) : null;
  const selected = products.findIndex(product => product.id === quick);
  const showDiff = differences && products.length > 1;
  return <>
    {products.length > 1 && <label className="gd-check">
      <input type="checkbox" checked={differences} onChange={event => setDifferences(event.target.checked)} />
      Show only differences
    </label>}
    <div className="comparison-scroll" role="region" tabIndex="0" aria-label="Product comparison table">
      <table className="comparison-table" style={{"--items": products.length}}>
        <thead><tr>
          <th scope="col">Your picks</th>
          {products.map((p, i) => (
            <th key={p.id} scope="col">
              <div className="gd-change">
                <button aria-label={"Replace " + p.name} onClick={() => onReplace(p.id)}><ArrowLeftRight aria-hidden="true" size={15} /> Replace</button>
                <button aria-label={"Remove " + p.name + " from comparison"} onClick={() => onRemove(p.id)}><X aria-hidden="true" size={18} /></button>
              </div>
              <Link to={productPath(p.id, offers[i])}>
                <ProductImage product={{...p, selectedColor: offers[i]?.selectedColor}} />
                <small>{p.brand}</small>
                {p.name}
              </Link>
            </th>
          ))}
        </tr></thead>
        <tbody>
          {rows.filter(row => !showDiff || row.different).map(row => (
            <tr key={row.key} className={row.different ? "gd-different" : ""}>
              <th scope="row">{row.label}</th>
              {row.values.map((value,i) => (
                <td key={products[i].id}>
                  {row.key === "price" ? <>
                    <strong>{value}</strong>
                    {offers[i]?.available && lowest === offers[i].price && <small className="gd-lowest">Lowest in stock</small>}
                    {offers[i]?.available && <small>{[offers[i].selectedColor, offers[i].selectedSize].filter(Boolean).join(" · ")}</small>}
                  </> : value || "—"}
                </td>
              ))}
            </tr>
          ))}
          {showDiff && !rows.some(row => row.different) && <tr><td colSpan={products.length + 1}>All listed details match.</td></tr>}
          <tr>
            <th scope="row">Shop</th>
            {products.map((p,i) => <td key={p.id}>
              {offers[i]?.available ?
                <button className="gd-primary" aria-label={"Quick add " + p.name} onClick={() => setQuick(p.id)}>Quick add</button> :
                <Link className="gd-primary" to={productPath(p.id)}>View product</Link>}
            </td>)}
          </tr>
        </tbody>
      </table>
    </div>
    {selected >= 0 && offers[selected]?.available &&
      <Modal title={products[selected].name} onClose={() => setQuick(null)} className="quick-modal">
        <ProductOptions product={{...products[selected], selectedColor: offers[selected].selectedColor,
          selectedSize: offers[selected].selectedSize}} onAdded={() => setQuick(null)} showSupporting={false} />
      </Modal>}
  </>;
}

export default function ComparePage() {
  const { products, loaded, fullCatalogError, refreshProducts, ensureProducts, publicRoute } = useCatalog();
  const { compareIds, setComparison, toggleCompare } = useShoppingTools();
  const { shoppingKey, notify } = useStore();
  const [params, setParams] = useSearchParams();
  const key = shoppingKey("gymdrobe-compare-snapshot");
  const [saved, setSaved] = useState(() => shortlist(readStorage(key, [])));
  const [picker, setPicker] = useState(null);
  const [link, setLink] = useState("");
  const guide = params.has("guide");
  const shared = params.has("items");
  // Shared links and saved lists need at most four products. Fetch the full
  // catalogue only when the user opens a picker or needs recommendations.
  const ids = shortlist(shared ? params.get("items").split(",") : compareIds);
  const selection = guide ? "" : ids.join(",");
  const { load, getPage } = publicRoute;
  const paths = useMemo(() => selection ? selection.split(",").map(id =>
    "/products/" + encodeURIComponent(id) + "?view=detail") : [], [selection]);
  const needsCatalogue = guide || picker !== null;
  useEffect(() => {
    if (needsCatalogue || loaded) ensureProducts();
  }, [needsCatalogue, loaded, ensureProducts]);
  useEffect(() => {
    if (!loaded) paths.forEach(path => load(path));
    function refresh() {
      if (document.hidden) return;
      if (loaded) ensureProducts();
      else paths.forEach(path => load(path, 1, true, true));
    }
    if (!paths.length) return;
    document.addEventListener("visibilitychange", refresh);
    const timer = setInterval(refresh, 300000);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(timer);
    };
  }, [paths, load, loaded, ensureProducts]);
  const pages = loaded ? [] : paths.map(getPage);
  const failed = pages.some(row => row?.error && row.error.status !== 404);
  const loading = pages.some(row => !row?.finished);
  const compared = ids.map((id,i) => loaded ? products.find(p => p.id === id) :
    pages[i]?.rows.find(p => p.id === id)).filter(Boolean);
  const currentIds = compared.map(p => p.id);

  function update(next) {
    setLink("");
    if (shared) setParams({items: next.join(",")}, {replace:true});
    else setComparison(next);
  }
  function save() {
    if (!writeStorage(key, currentIds)) {
      notify("Your browser couldn’t save this comparison.", "error");
      return;
    }
    setSaved(currentIds);
    notify("Comparison saved on this device.");
  }
  async function share() {
    const url = new URL("/compare", /^https?:$/.test(location.protocol) && location.hostname !== "localhost"
      ? location.origin : "https://www.gymdrobe.com");
    url.searchParams.set("items", currentIds.join(","));
    try {
      if (navigator.share) await navigator.share({title:"GymDrobe comparison",url:url.href});
      else {
        await navigator.clipboard.writeText(url.href);
        notify("Comparison link copied.");
      }
    } catch (e) {
      if (e.name !== "AbortError") setLink(url.href);
    }
  }
  return <div className="page gd-compare">
    <nav aria-label="Shopping tools">
      <Link to="/compare" aria-current={!guide ? "page" : undefined}>Compare ({compareIds.length})</Link>
      <Link to="/compare?guide=1" aria-current={guide ? "page" : undefined}>Help Me Choose</Link>
    </nav>
    {failed || (needsCatalogue && fullCatalogError) ?
      <p role="alert">We couldn’t load current products. <button onClick={() => {
        if (failed) paths.forEach(path => load(path, 1, true));
        if (needsCatalogue && fullCatalogError) refreshProducts();
      }}>Retry</button></p> :
      loading ? <p role="status">Loading your picks…</p> :
      guide ? <ChoiceGuide {...{products,compareIds,toggleCompare}} ready={loaded} /> : <>
        <h1>{shared ? "Shared comparison" : "Compare products"}</h1>
        <p>{compared.length < 2 ? "Pick two to four products from any brand to see them side by side." :
          "Differences are highlighted. Prices may vary by size or colour."}</p>
        <div className="gd-actions">
          {currentIds.length < 4 && <button className="gd-primary" onClick={() => setPicker("")}><Plus size={17} /> Add product</button>}
          {currentIds.length > 1 && <>
            <button aria-label="Save comparison" onClick={save}><Bookmark size={16} /> Save<span className="gd-wide">comparison</span></button>
            <button onClick={share}><Share2 size={16} /> Share</button>
          </>}
          {!!saved.length && <Link to={"/compare?items=" + saved.join(",")}>Open saved</Link>}
          {shared && <Link to="/compare">Back to my picks</Link>}
        </div>
        {link && <label>Copy this link<input value={link} readOnly onFocus={e => e.target.select()} /></label>}
        {ids.length !== currentIds.length && <p role="status">Some products are no longer listed.
          <button onClick={() => update(currentIds)}>Remove missing items</button></p>}
        {!!compared.length && <Comparison products={compared}
          onRemove={id => update(currentIds.filter(value => value !== id))} onReplace={setPicker} />}
        {picker !== null && !loaded && <p role="status">Loading products…</p>}
        {picker !== null && loaded && <Picker {...{products}} ids={currentIds} replacing={!!picker} close={() => setPicker(null)}
          pick={id => {
            update(picker ? currentIds.map(value => value === picker ? id : value) : [...currentIds,id]);
            setPicker(null);
          }} />}
      </>}
  </div>;
}
