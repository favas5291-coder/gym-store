import { inr } from "./brandOffer.js";
// Only answers what the brand reported. This never changes sellable quantity.
export function previewStatus(product, color, size, now = Date.now()) {
  const data = product.previewStatus;
  const all = data?.expires > now && Array.isArray(data.options) ? data.options : [];
  const matches = all.filter(o => (!color || o.color === color) && (!size || o.size === size));
  const sold = matches.length > 0 && matches.every(o => o.state === "sold");
  const allSold = sold && all.every(o => o.state === "sold");
  // A display commitment cannot be used to build a checkout quote.
  const priced = product.catalogueOnly && data?.retailUntil > now && matches.length &&
    matches.every(o => Number.isSafeInteger(o.retailPaise) && o.retailPaise > 0);
  const amount = priced ? Math.min(...matches.map(o=>o.retailPaise)) : null;
  const from = priced && matches.some(o=>o.retailPaise !== amount);
  const reference = priced && !from && matches[0].referencePaise;
  const deal = Number.isSafeInteger(reference) && reference > amount &&
    matches.every(o=>o.referencePaise === reference)
    ? { reference, savings:reference-amount, percent:Math.floor((reference-amount)*100/reference),
        badge:matches.every(o=>o.badge === true) } : null;
  const availability = sold ? "Out of stock" : priced ? "Temporarily unavailable" : "Currently unavailable";
  const label = priced ? (from ? "From " : "") + inr(amount) : availability;
  return { label, stock: priced ? availability : "", sold, matches, allSold,
    price:priced ? amount / 100 : null, deal, from, availability };
}
