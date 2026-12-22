import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { catalogueBrands, brandFilterPath } from "../utils/brandIdentity.js";
import { brandStorePath } from "../utils/promotions.js";
import { collectionPathForCategory } from "../utils/storefrontCollections.js";

const departments = [
  ["Women", "/shop?gender=Women"], ["Men", "/shop?gender=Men"],
  ["Activewear", "/shop?department=workout"], ["Compression", "/collections/compression-t-shirts"],
  ["Accessories", "/shop?department=accessories"], ["Footwear", "/shop?department=shoes"],
  ["Gym bags", "/collections/gym-bags"], ["Nutrition", "/shop?department=supplements"],
  ["Wellness", "/?edit=wellness"], ["New arrivals", "/shop?collection=new"],
];

const edits = [["All", "/"], ["Premium", "/?edit=premium"], ["Top 20", "/?edit=top20"], ["Wellness", "/?edit=wellness"]];

function savedLinks(products) {
  const categories = new Set(products.map(row => row.category).filter(Boolean));
  return [...categories].map(name => [
    name === "BAG" ? "Gym bags" : name === "Compression T-shirt" ? "Compression" : name,
    collectionPathForCategory(name) || "/shop?" + new URLSearchParams({ search: name }),
  ]);
}

function Flyout({ name, to, links }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  const panel = useRef(null);
  const { key } = useLocation();
  useEffect(() => { setOpen(false); }, [key]);
  return <div className="market-menu"
    onPointerEnter={event => { if (event.pointerType === "mouse") setOpen(true); }}
    onPointerLeave={event => { if (event.pointerType === "mouse") setOpen(false); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }}>
    <Link to={to} ref={trigger} aria-expanded={open} onKeyDown={event => {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      setOpen(true);
      requestAnimationFrame(() => panel.current?.querySelector("a")?.focus());
    }}>{name}</Link>
    {open && <div className="market-menu-list" ref={panel}>
      {links.map(([title, href]) => <Link key={title} to={href}>{title}</Link>)}
      <Link to={to}>All {name.toLowerCase()} →</Link>
    </div>}
  </div>;
}

export function MarketLinks({ products = [], browse = false }) {
  const links = useMemo(() => browse ? savedLinks(products) : departments, [browse, products]);
  const brands = useMemo(() => catalogueBrands(products).slice(0, 10).map(({ name }) =>
    [name, browse || brandStorePath(name) === "/brands" ? brandFilterPath(name) : brandStorePath(name)]),
  [browse, products]);
  return <nav className="market-links" aria-label="Main categories">
    <Flyout name="Categories" to="/categories" links={links.slice(0, 10)} />
    <Flyout name="Brands" to="/brands" links={brands} />
    {browse ? <>
      <Link to="/shop">Catalogue</Link>
      <a href="/shipping-and-returns.html">Shipping &amp; returns</a>
      <Link to="/help">Help</Link>
    </> : <>
      <Link to="/?edit=premium">Premium</Link>
      <Link to="/shop?department=workout">GymDrobe Fashion</Link>
      <Link to="/play">Play</Link>
    </>}
  </nav>;
}

export function ShopShortcut() {
  return <Link to="/categories" className="market-shop">Shop <ChevronDown size={15} aria-hidden /></Link>;
}

export function DepartmentStrip({ products = [], browse = false }) {
  const { pathname, search } = useLocation();
  const links = useMemo(() => browse ? savedLinks(products) : departments, [browse, products]);
  const mobileLinks = browse ? [["All", "/"], ...links.slice(0, 3)] : edits;
  return <>
    <nav className="market-departments" aria-label="Departments">
      <div>{links.slice(0, 10).map(([name, href]) =>
        <Link key={href + name} to={href} aria-current={href === pathname + search ? "page" : undefined}>{name}</Link>)}
        <Link className="market-sale" to={browse ? "/shop" : "/offers"}>{browse ? "Explore" : "Sale"}</Link>
      </div>
    </nav>
    {(browse || pathname === "/") && <nav className="market-edits" aria-label="Collections and edits">
      {mobileLinks.map(([label, href]) => <Link key={href} to={href}
        aria-current={href === pathname + search ? "page" : undefined}>{label}</Link>)}
    </nav>}
  </>;
}
