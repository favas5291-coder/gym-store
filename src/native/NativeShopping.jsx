import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { House, Grid2X2, Search, Heart, UserRound, ShoppingBag, ArrowUpRight } from "lucide-react";
import { useStore } from "../context/StoreContext.jsx";
import { useCatalog } from "../context/CatalogContext.jsx";
import { SHOP_DEPARTMENTS, catalogOptions, productDepartment } from "../utils/catalog.js";
import { collectionPathForCategory } from "../utils/storefrontCollections.js";
import { isNativeApp } from "./platform.js";
import PhotoSearchButton from "../components/PhotoSearchButton.jsx";
import { searchCatalogue } from "../utils/smartSearch.js";

export function NativeShoppingNavigation() {
  const { cart } = useStore();
  const { pathname } = useLocation();
  const [offline, setOffline] = useState(() => navigator.onLine === false);
  useEffect(() => {
    const update = () => setOffline(navigator.onLine === false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport;
    const update = () => {
      const focused = document.activeElement?.matches('input,textarea,select,[contenteditable="true"]');
      const keyboard = Boolean(focused && viewport && window.innerHeight - viewport.height > 150);
      document.documentElement.classList.toggle('shopping-keyboard-open', keyboard);
      if (keyboard) requestAnimationFrame(() => document.activeElement?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    };
    viewport?.addEventListener('resize', update); document.addEventListener('focusin', update); document.addEventListener('focusout', update);
    return () => { viewport?.removeEventListener('resize', update); document.removeEventListener('focusin', update); document.removeEventListener('focusout', update); document.documentElement.classList.remove('shopping-keyboard-open'); };
  }, []);
  if (/^\/(admin|supplier|dev)(\/|$)/.test(pathname)) return null;
  const count = cart.reduce((sum, item) => sum + Math.max(0, Math.floor(Number(item.quantity) || 0)), 0);
  const account = /^\/(account|orders|addresses|saved|notifications|help|support|track|login|register)(\/|$)/.test(pathname);
  const tabs = [["/", "Home", House], ["/categories", "Categories", Grid2X2], ["/wishlist", "Wishlist", Heart], ["/cart", "Cart", ShoppingBag], ["/account", "Account", UserRound]];
  return <>
    {isNativeApp() && offline && <div className="native-offline" role="status">You’re offline. Your saved bag is kept on this device. Reconnect to check stock or pay.</div>}
    <nav className="shopping-bottom-nav" aria-label="Shopping navigation">
      {tabs.map(([to, label, Icon]) => {
        const active = to === '/account' ? account : to === '/' ? pathname === '/' : pathname === to || (to === '/categories' && (pathname === '/shop' || pathname === '/brands' || pathname.startsWith('/collections/'))) || (to === '/cart' && pathname === '/checkout');
        return <Link key={to} to={to} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined} aria-label={label === 'Cart' ? `Cart, ${count} items` : label}><span className="shopping-tab-icon"><Icon size={22} strokeWidth={active ? 2 : 1.65} aria-hidden="true"/>{label === 'Cart' && count > 0 && <span className="shopping-cart-badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>}</span><span>{label}</span></Link>;
      })}
    </nav>
  </>;
}

// Packaged browsers also have the build's public directory, but no generated
// web document. Keep these previews local to Categories, outside store state.
function SavedCategories() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/browse-directory.json", { credentials: "omit", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (controller.signal.aborted || data?.navigationOnly !== true || !Array.isArray(data.items)) return;
        setItems(data.items.filter(item => typeof item?.category === "string" && item.category.trim() &&
          typeof item.name === "string" && item.name.trim() && /^[a-f0-9]{24}$/.test(item.id)));
      }).catch(() => {});
    return () => controller.abort();
  }, []);
  if (!items.length) return null;
  return <aside aria-label="Saved categories">
    <p>Saved collections · Browse only. Prices and availability require a live connection.</p>
    {SHOP_DEPARTMENTS.map(department => {
      const group = items.filter(item => productDepartment(item) === department.id);
      if (!group.length) return null;
      return <section className="native-collection" key={department.id}>
        <h2>{department.title}</h2>
        {[...new Set(group.map(item => item.category))].map(category => (
          <details key={category}>
            <summary style={{ padding: "12px 0" }}>
              {{ BAG: "Gym bags", "Compression T-shirt": "Compression T-shirts" }[category] || category}
            </summary>
            <ul>{group.filter(item => item.category === category).map(item =>
              <li key={item.id}>{item.name}</li>
            )}</ul>
          </details>
        ))}
      </section>;
    })}
  </aside>;
}

export function NativeCategoriesPage() {
  const { products, loading, error } = useCatalog();
  return <div className="page native-discover">
    <h1>Shop by category</h1>
    {loading && <p role="status">Loading collections…</p>}
    {error && <p role="alert">Collections could not load. Check your connection and try again.</p>}
    {(loading || error) && !products.length && <SavedCategories />}
    {SHOP_DEPARTMENTS.map((department) => {
      const scoped = products.filter((product) => productDepartment(product) === department.id);
      if (!scoped.length) return null;
      return <section className="native-collection" key={department.id}>
        <Link to={`/shop?department=${department.id}`}><h2>{department.title}</h2><ArrowUpRight aria-hidden="true" size={24}/></Link>
        <div>{catalogOptions(scoped, "category").map((category) => <Link key={category} to={collectionPathForCategory(category) || `/shop?${new URLSearchParams({ department: department.id, category })}`}>{{ BAG: "Gym bags", SNEAKERS: "Sneakers", "Compression T-shirt": "Compression T-shirts" }[category] || category}</Link>)}</div>
      </section>;
    })}
    <Link className="button secondary" to="/brands">Shop by brand</Link>
    <Link className="button secondary" to="/shop">Explore all products</Link>
  </div>;
}

export function NativeSearchPage() {
  const navigate = useNavigate();
  const { products } = useCatalog();
  const [query, setQuery] = useState("");
  const [settled, setSettled] = useState("");
  const [active, setActive] = useState(-1);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(query.trim()), 240);
    return () => clearTimeout(timer);
  }, [query]);
  const current = settled && settled === query.trim();
  const search = useMemo(
    () => current ? searchCatalogue(products, settled, { limit: 5 }) : null,
    [products, settled, current],
  );
  const options = [
    ...(search?.products || []).map((product) => ({
      label: product.name,
      detail: product.category,
      href: "/product/" + encodeURIComponent(String(product.id || product._id)),
    })),
    ...(search?.categories || []).slice(0, 3).map((category) => ({
      label: "Category: " + category,
      href: "/shop?" + new URLSearchParams({ category }),
    })),
  ];
  function submit(term = query) {
    const clean = term.trim();
    if (clean) navigate("/shop?" + new URLSearchParams({ search: clean }));
  }
  return <div className="page native-discover">
    <p className="eyebrow">MADE FOR YOUR WORKOUT</p>
    <h1>What’s in your next session?</h1>
    <form className="native-search-form" role="search" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <label className="sr-only" htmlFor="app-search">Search GymDrobe</label>
      <input id="app-search" type="search" role="combobox" aria-expanded={Boolean(query.trim() && current && options.length)}
        aria-controls={query.trim() && current && options.length ? "native-smart-suggestions" : undefined} aria-autocomplete="list"
        aria-activedescendant={active >= 0 && current ? "native-smart-option-" + active : undefined}
        enterKeyHint="search" placeholder="Shoes, tees, shakers…" value={query}
        onChange={(event) => { setQuery(event.target.value); setActive(-1); }} maxLength={120}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (["ArrowDown", "ArrowUp"].includes(event.key) && options.length) {
            event.preventDefault();
            setActive((old) => (old + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
          } else if (event.key === "Enter" && active >= 0 && options[active]) {
            event.preventDefault();
            navigate(options[active].href);
          } else if (event.key === "Escape") setActive(-1);
        }}
      />
      <PhotoSearchButton />
      <button type="submit" aria-label="Search products" disabled={!query.trim()}><Search size={24}/></button>
    </form>
    {query.trim() && current && <div className="native-smart-panel">
      {search?.correctedQuery && <button type="button" onClick={() => submit(search.correctedQuery)}>
        Did you mean “{search.correctedQuery}”?
      </button>}
      {options.length > 0 && <ul id="native-smart-suggestions" role="listbox" aria-label="Matching products and categories">
        {options.map((option, index) => <li role="presentation" key={option.href}>
          <Link role="option" id={"native-smart-option-" + index} aria-selected={index === active}
            to={option.href}>{option.label}{option.detail && <small>{option.detail}</small>}</Link>
        </li>)}
      </ul>}
      {options.length === 0 && <p>No product suggestions yet. You can still search the full shop.</p>}
    </div>}
    <Link className="text-link" to="/categories">Browse categories</Link>
    <Link className="text-link" to="/brands">All brands</Link>
  </div>;
}
