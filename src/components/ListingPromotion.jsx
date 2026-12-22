import { Link } from "react-router-dom";
import { brandStorePath, placementParams } from "../utils/promotions.js";
import BrandPromotion from "./BrandPromotion.jsx";

export default function ListingPromotion({ search, category }) {
  const context = placementParams(search, category);
  if (!context) return null;
  const store = context.placement === "brand" && brandStorePath(context.brand);
  return <>
    {store && store !== "/brands" &&
      <div className="gd-promo-shell"><Link className="gd-promo-store-link" to={store}>Visit {context.brand} store →</Link></div>}
    <BrandPromotion {...context} />
  </>;
}
