import { useMemo } from "react";
import ProductReviews from "./ProductReviews.jsx";
import ProductRow from "./ProductRow.jsx";
import RecentlyViewed from "./RecentlyViewed.jsx";
import { orderableOffer } from "../utils/productPurchase.js";
import { rankRelated } from "../utils/commerce.js";

// The primary purchase controls do not wait for reviews or a catalogue ranking.
export default function ProductExtras({ product, products }) {
  const related = useMemo(() => rankRelated(product, products)
    .filter(item => orderableOffer(item)?.price > 0)
    .slice(0, 5), [product, products]);
  return <>
    <ProductReviews product={product} />
    {related.length > 0 && <ProductRow title="Explore similar products" products={related} />}
    <RecentlyViewed exclude={product.id ?? product._id} />
  </>;
}
