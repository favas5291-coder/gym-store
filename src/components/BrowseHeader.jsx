import { CircleHelp, Grid2X2, House, Search, Store } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { DepartmentStrip, MarketLinks, ShopShortcut } from "./MarketLinks.jsx";

const tabs = [["/", "Home", House], ["/categories", "Categories", Grid2X2], ["/brands", "Brands", Store], ["/help", "Help", CircleHelp]];

export default function BrowseHeader({ products, query, onSearch }) {
  const { pathname } = useLocation();
  return <>
    <div role="banner" className="market-header market-saved">
      <div className="market-main">
        <Link to="/" aria-label="GymDrobe home" className="market-logo">
          <img src="/brand/gymdrobe-wordmark-green.webp" alt="GymDrobe" width="720" height="134" />
        </Link>
        <MarketLinks products={products} browse />
        <label className="od-search">
          <Search size={19} aria-hidden />
          <input type="search" value={query} onChange={event => onSearch(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
            aria-label="Search products" placeholder="Search products and brands" maxLength={100} />
        </label>
        <ShopShortcut />
        <Link className="market-open" to="/shop">All products</Link>
      </div>
      <DepartmentStrip products={products} browse />
    </div>
    <nav className="shopping-bottom-nav market-tabs" aria-label="Browse navigation">
      {tabs.map(([href, label, Icon]) => <Link key={href} to={href}
        aria-current={pathname === href ? "page" : undefined}>
        <span className="shopping-tab-icon"><Icon size={21} strokeWidth={1.7} aria-hidden /></span>{label}
      </Link>)}
    </nav>
  </>;
}
