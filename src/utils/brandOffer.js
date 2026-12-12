import { marketplaceVariantPrice } from "./productPricing.js";
export function brandOffer(product, size, color, price, now = Date.now()) {
  if (!(product?.offerUntil > now)) return null;
  const row = marketplaceVariantPrice(product, size, color);
  const deal = product.variantPrices?.length
    ? row?.comparison
    : product.listComparison;
  const paid = Math.round(price * 100);
  if (
    !deal ||
    !(paid > 0) ||
    !Number.isSafeInteger(deal.reference) ||
    !(deal.reference > paid) ||
    deal.reference - paid !== deal.savings ||
    (deal.expires != null && !(deal.expires > now))
  )
    return null;
  return {
    ...deal,
    percent: Math.floor((deal.savings * 100) / deal.reference),
    until: Math.min(product.offerUntil, deal.expires ?? Infinity),
  };
}
export const inr = (paise) =>
  "₹" + (paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
