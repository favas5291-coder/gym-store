import { useState } from "react";
import { Link } from "react-router-dom";
import { useStore } from "../context/StoreContext.jsx";
import { filterProducts } from "../utils/catalog.js";
import { catalogueOffer } from "../utils/catalogueOffer.js";
import ProductCard from "../components/ProductCard.jsx";
import EmptyState from "../components/EmptyState.jsx";
import ShoppingSyncNotice from "../components/ShoppingSyncNotice.jsx";
export default function WishlistPage() {
  const { wishlist } = useStore(),
    [search, setSearch] = useState(""),
    [sort, setSort] = useState("recommended"),
    [available, setAvailable] = useState(false);
  if (!wishlist.length)
    return (
      <><ShoppingSyncNotice standalone/><EmptyState title="Your wishlist is waiting">
        Save the gear you love using the heart on any product.
      </EmptyState></>
    );
  const result = filterProducts(
    wishlist,
    new URLSearchParams({
      search,
      sort,
      availability: available ? "in-stock" : "",
    }),
  );
  return (
    <div className="page gd-wishlist">
      <ShoppingSyncNotice />
      <div className="page-heading">
        <h1>
          My wishlist <span>{wishlist.length} {wishlist.length === 1 ? "item" : "items"}</span>
        </h1>
        <Link className="text-link" to="/saved">
          Saved for later →
        </Link>
      </div>
      <details className="gd-wishlist-controls"><summary>Search and filter</summary>
      <div className="browse-controls">
        <div className="field">
          <label htmlFor="wishlist-search">Search your wishlist</label>
          <input
            id="wishlist-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <label className="sort-label">
          Sort by{" "}
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="recommended">Recommended</option>
            <option value="price-low">Price: Low to high</option>
            <option value="price-high">Price: High to low</option>
            <option value="rating">Customer rating</option>
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={available}
            onChange={(e) => setAvailable(e.target.checked)}
          />
          In stock only
        </label>
      </div>
      </details>
      {result.length !== wishlist.length && <p className="muted">{result.length} matching {result.length === 1 ? "item" : "items"}</p>}
      {result.length ? (
        <div className={`product-grid wishlist-grid${wishlist.length === 1 ? " single-saved" : ""}`}>
          {result.map((product) => (
            <ProductCard key={product.id} product={product} fromWishlist
              matchedOffer={product.wishlistColor ? catalogueOffer(product, [product.wishlistColor]) : null}
              photoSizes={wishlist.length === 1 ? "(max-width: 700px) calc(38vw - 15px), 300px" : undefined} />
          ))}
        </div>
      ) : (
        <p className="panel">
          No saved items match. Try another search or turn off the stock filter.
        </p>
      )}
    </div>
  );
}
