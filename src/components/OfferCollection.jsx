import { useCatalog } from "../context/CatalogContext";
import { brandOffer } from "../utils/brandOffer";
import { catalogueOffer } from "../utils/catalogueOffer";
import { useDeadline } from "./BrandPrice";
import ProductFeed from "./ProductFeed.jsx";
import { useSearchParams } from "react-router-dom";
import { cardIdentity, distinctCards } from "../utils/productPages.js";

export default function OfferCollection() {
  const { products, loading, error } = useCatalog();
  const [params, setParams] = useSearchParams();
  const minimum = Number(params.get("saving")) || 0;
  const sort = params.get("sort") || "saving";
  function change(key, value) {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next);
  }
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
    (sort === "saving"
      ? b.savings - a.savings
      : sort === "low"
        ? a.offer.price - b.offer.price
        : sort === "high"
          ? b.offer.price - a.offer.price
          : (b.product.offerStarted||0)-(a.product.offerStarted||0)) ||
      cardIdentity(a.product).localeCompare(cardIdentity(b.product)),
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
          onChange={(e) => change("saving", e.target.value)}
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
          onChange={(e) => change("sort", e.target.value)}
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
      {choices.length > 0 && <ProductFeed key={params.toString()} scope={params.toString()}
        className="gd-deals" rows={distinctCards(choices.map(row => row.product))}
        offers={new Map(choices.map(row => [row.product, row.offer]))} />}
    </section>
  );
}
