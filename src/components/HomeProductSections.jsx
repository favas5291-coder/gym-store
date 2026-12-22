import { Fragment, useState } from "react";
import { shelfOrder } from "../utils/homeMerchandising.js";
import HomeBrandGrid from "./HomeBrandGrid.jsx";
import { useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { useCatalog } from "../context/CatalogContext.jsx";
import { discoveryNeeds, discoveryOffer } from "../utils/discovery.js";
import { homeCollections } from "../utils/homeCollections.js";
import { productDepartment } from "../utils/catalog.js";
import { homeCategorySizes } from "../utils/responsiveProductImage.js";
import { ProductImage } from "./StorefrontShared.jsx";
import ProductRow from "./ProductRow.jsx";
import "../styles/home-womens-gear.css";

const categoryPath = "/products?view=cards&placement=categories&limit=12";

const categoryCaptions = new Map([
  ["CREATINE", "Creatine"],
  ["HYGIENE", "Hygiene"],
  ["BAG", "Bag"],
]);

function CategorySection({ title, products, gender, departments, id }) {
  const tiles = useMemo(() => {
    const groups = new Map();
    for (const product of products) {
      if (gender && String(product.gender).toLowerCase() !== gender.toLowerCase()) continue;
      if (departments && !departments.includes(productDepartment(product))) continue;
      const category = product.category;
      if (!category || groups.has(category)) continue;
      const params = new URLSearchParams({ category });
      if (gender) params.set("gender", gender);
      groups.set(category, { product, to: `/shop?${params}` });
    }
    return [...groups.entries()].slice(0, 4);
  }, [products, gender, departments]);
  if (!tiles.length) return null;
  const womensGear = gender === "Women";
  return <section className={`gm-section athletic-categories${womensGear ? " womens-workout-gear" : ""}`} id={id} aria-label={title}>
    <h2>{title}</h2>
    <div className="athletic-category-grid">
      {tiles.map(([category, { product, to }]) => <Link key={category} to={to}>
        <div className="athletic-category-image"><ProductImage product={product} decorative sizes={homeCategorySizes} /></div>
        <span>{(womensGear && categoryCaptions.get(category)) || category}</span>
      </Link>)}
    </div>
  </section>;
}

export default function HomeProductSections({ layout }) {
  const [small, setSmall] = useState(() => typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(max-width: 700px)")?.matches));
  useEffect(() => {
    const query = window.matchMedia?.("(max-width: 700px)");
    const changed = () => setSmall(Boolean(query?.matches));
    query?.addEventListener?.("change", changed);
    return () => query?.removeEventListener?.("change", changed);
  }, []);
  const order = shelfOrder(layout, small ? "mobile" : "desktop");
  const marker = order.find(id => id !== "featured");
  const { products: fullCatalogue, homeProducts, loaded, loading, error, publicRoute, refreshProducts } = useCatalog();
  const products = loaded ? fullCatalogue : homeProducts;
  const completeHome = loaded || Boolean(homeProducts.length && !homeProducts[0].cardSummary && publicRoute.total === homeProducts.length);
  const categories = publicRoute.getPage(categoryPath);
  const loadPage = publicRoute.load;
  const categoriesStart = useRef(null);
  useEffect(() => {
    if (!marker || completeHome || !homeProducts.length || categories?.finished) return;
    const ensureProducts = () => loadPage(categoryPath);
    if (!window.IntersectionObserver) { ensureProducts(); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        ensureProducts();
      }
    }, {rootMargin: "350px 0px"});
    if (categoriesStart.current) observer.observe(categoriesStart.current);
    return () => observer.disconnect();
  }, [marker, completeHome, homeProducts, categories?.finished, loadPage]);
  const { lead, available } = useMemo(() => homeCollections(products), [products]);
  // Keep the existing lead selection, then fill the desktop rail with distinct gear.
  const featuredProducts = useMemo(() => {
    const leadIds = new Set(lead.map(product => product.id));
    return [...lead, ...available.filter(product => !leadIds.has(product.id))].slice(0, 8);
  }, [lead, available]);
  const featuredRows = !loaded && publicRoute.placement === "home" ? homeProducts : featuredProducts;
  const categoryRows = completeHome ? available : categories?.rows || [];
  const featured = featuredRows.length
    ? <ProductRow title="Featured gear" id="featured" products={featuredRows} to="/shop" grid featured />
    : <section id="featured" className="gm-section catalog-status" aria-live="polite">
        <h2>{loading ? "Loading featured gear…" : error ? "Featured gear couldn’t load." : "More gear is on the way."}</h2>
        {loading && <div className="opening-placeholders" aria-hidden="true"><i/><i/><i/><i/></div>}
        {error && <button type="button" className="button" onClick={publicRoute.active ? publicRoute.refresh : refreshProducts}>Retry collection</button>}
      </section>;
  const blocks = {
    featured,
    women: <CategorySection title="Women’s workout gear" products={categoryRows} gender="Women" id="categories" />,
    men: <CategorySection title="Men’s workout gear" products={categoryRows} gender="Men" />,
    accessories: <CategorySection title="Accessories & essentials" products={categoryRows} departments={["accessories", "hydration"]} />,
    brands: categoryRows.length > 0 && <HomeBrandGrid products={categoryRows}/>,
    need: categoryRows.length > 0 && <nav className="gm-section" aria-label="Shop by need">
      <h2>Shop by need</h2>
      <div className="discovery-refinements">{discoveryNeeds.filter(rule => categoryRows.some(product =>
        discoveryOffer(product, new URLSearchParams({ need: rule.id })))).map(rule =>
        <Link key={rule.id} className="discovery-link" to={"/shop?need=" + rule.id}>{rule.label}</Link>)}</div>
    </nav>,
  };
  return <>
    {order.map(id => <Fragment key={id}>
      {id === marker && <div ref={categoriesStart} aria-hidden="true" />}
      {id === marker && categories?.error && !loaded &&
        <button className="button" onClick={() => loadPage(categoryPath, 1, true)}>Retry categories</button>}
      {blocks[id]}
    </Fragment>)}
    <section className="gm-section athletic-support" aria-label="Shopping support">
      <Link to="/orders">Track your order</Link><Link to="/help">Contact GymDrobe</Link><a href="/shipping-and-returns.html">Delivery & exchanges</a>
    </section>
  </>;
}
