import BrandPromotion from "../components/BrandPromotion.jsx";
import { brandStorePath, placementParams } from "../utils/promotions.js";
import { Link, useLocation } from "react-router-dom";
import ProductSection from "../components/ProductSection.jsx";
import { STOREFRONT_COLLECTIONS } from "../utils/storefrontCollections.js";

export default function Shop() {
  const { pathname, search } = useLocation();
  const path = pathname.replace(/\/+$/, "");
  const collection = Object.hasOwn(STOREFRONT_COLLECTIONS, path) ? STOREFRONT_COLLECTIONS[path] : undefined;
  const context = placementParams(search, collection?.category);
  return <>
    {context?.placement === "brand" && brandStorePath(context.brand) !== "/brands" &&
      <div className="gd-promo-shell"><Link className="gd-promo-store-link" to={brandStorePath(context.brand)}>Visit {context.brand} store →</Link></div>}
    {context && <BrandPromotion {...context} />}
    <ProductSection storefrontCollection={collection} />
  </>;
}
