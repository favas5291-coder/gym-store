import { previewStatus } from "../utils/previewStatus.js";
import { useEffect, useState } from "react";
import { brandOffer, inr } from "../utils/brandOffer";
import "./BrandPrice.css";
import { watchPriceDeadline } from "../utils/priceDeadlines.js";

export function useDeadline(until) {
  const [revision, tick] = useState(0);
  useEffect(() => watchPriceDeadline(until, () => tick(n => n + 1)), [until]);
  return revision;
}
export function RecordedPrice({ item }) {
  const p = item.brandListPaise;
  return p > Math.round(item.price * 100) ? (
    <small>
      {" "}
      · Brand list price at purchase <del>{inr(p)}</del>
    </small>
  ) : null;
}
export default function BrandPrice({
  product,
  size,
  color,
  price,
  detail = false,
  children,
}) {
  const preview = product?.catalogueOnly ? previewStatus(product,color,size) : null;
  const offer = preview ? preview.deal : brandOffer(product, size, color, price);
  useDeadline(product?.previewStatus?.retailUntil);
  useDeadline(product?.catalogueOnly ? product.previewStatus?.expires : offer?.until);
  if (preview && !offer) return <strong>{preview.label}</strong>;
  if (preview) price = preview.price;
  if (!offer) return children;
  return (
    <span className="gd-reference">
      <strong aria-label={"GymDrobe price " + inr(Math.round(price * 100))}>
        {inr(Math.round(price * 100))}
      </strong>
      <span>
        Brand list price <del>{inr(offer.reference)}</del>
      </span>
      {offer.badge && offer.percent > 0 && <b>{offer.percent}% OFF</b>}
      {detail && (
        <small>
          You save {inr(offer.savings)} against the brand’s list price.
        </small>
      )}
    </span>
  );
}
