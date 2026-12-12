import { useState } from "react";
import { useCatalog } from "../context/CatalogContext";
import { brandOffer } from "../utils/brandOffer";
import { catalogueOffer } from "../utils/catalogueOffer";
import { useDeadline } from "./BrandPrice";
import ProductCard from "./ProductCard";

export default function OfferCollection() {
  const { products, loading, error } = useCatalog();
  const [minimum, setMinimum] = useState(0),
    [sort, setSort] = useState("saving"),
    [limit, setLimit] = useState(24);
  const choices = [];
  let deadline = Infinity;
  for (const product of products || []) {
    if (!product.offerUntil) continue;
    let best = null;
    for (const row of product.variantPrices?.length
      ? product.variantPrices
      : [{}]) {
      if (product.variantPrices?.length && !row.comparison) continue;
      const scoped = product.variantPrices?.length ? {...product,variantPrices:[row]} : product;
      const offer = row.comparison ? catalogueOffer(scoped,[row.color||null],[row.size||null]) : catalogueOffer(product);
      if (!offer?.available) continue;
      const comparison = brandOffer(
        scoped,
        offer.size,
        offer.color,
        offer.price,
      );
      if (!comparison?.collection || comparison.percent < minimum) continue;
      deadline = Math.min(deadline, comparison.until);
      if (!best || comparison.savings > best.savings)
        best = { product, offer, savings: comparison.savings };
      if (!product.variantPrices?.length) break;
    }
    if (best) choices.push(best);
  }
  useDeadline(deadline);
  choices.sort((a, b) =>
    sort === "saving"
      ? b.savings - a.savings
      : sort === "low"
        ? a.offer.price - b.offer.price
        : sort === "high"
          ? b.offer.price - a.offer.price
          : (b.product.offerStarted||0)-(a.product.offerStarted||0),
  );
  return (
    <section aria-label="Brand offers">
      <h2>Brand offers</h2>
      <p className="muted">
        Savings are measured against the brand’s list price for the same option.
      </p>
      <div className="gd-deals-filters">
        <select
          aria-label="Minimum saving"
          value={minimum}
          onChange={(e) => setMinimum(Number(e.target.value))}
        >
          {[0, 10, 20, 30, 40, 50].map((n) => (
            <option key={n} value={n}>
              {n ? n + "% OFF and above" : "All offers"}
            </option>
          ))}
        </select>
        <select
          aria-label="Offer order"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="saving">Biggest savings</option>
          <option value="recent">Newly discounted</option>
          <option value="low">Price low to high</option>
          <option value="high">Price high to low</option>
        </select>
      </div>
      {!choices.length && (
        <p>
          {loading
            ? "Checking offers…"
            : error
              ? "Offers could not be loaded."
              : "No matching brand offers right now."}
        </p>
      )}
      <div className="gd-deals">
        {choices.slice(0, limit).map(({ product, offer }, i) => (
          <ProductCard
            key={product.id}
            product={product}
            matchedOffer={offer}
            priority={i < 2}
          />
        ))}
      </div>
      {choices.length > limit && (
        <button onClick={() => setLimit(limit + 24)}>More offers</button>
      )}
    </section>
  );
}
