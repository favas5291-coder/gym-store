import { lazy, Suspense } from "react";
import { useLocation } from "react-router-dom";
import ProductSection from "../components/ProductSection.jsx";
import { STOREFRONT_COLLECTIONS } from "../utils/storefrontCollections.js";

// A plain shop or department visit needs only the product grid. Don't pull
// campaign code, measurement or artwork onto the department navigation path.
const ListingPromotion = lazy(() => import("../components/ListingPromotion.jsx")
  .catch(() => ({ default: () => null })));

export default function Shop({ storefrontBrand } = {}) {
  const { pathname, search } = useLocation();
  if (storefrontBrand) return <ProductSection storefrontBrand={storefrontBrand} />;
  const path = pathname.replace(/\/+$/, "");
  const collection = Object.hasOwn(STOREFRONT_COLLECTIONS, path) ? STOREFRONT_COLLECTIONS[path] : undefined;
  const params = new URLSearchParams(search);
  const promote = collection || ["brand", "brandKey", "category", "search"].some(key => params.has(key));
  return <>
    {promote && <Suspense fallback={null}>
      <ListingPromotion search={search} category={collection?.category} />
    </Suspense>}
    <ProductSection storefrontCollection={collection} />
  </>;
}
