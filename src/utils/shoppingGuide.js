import { orderableOffer } from "./productPurchase.js";

const words = text => String(text || "").toLowerCase().replace(/t[ -]?shirts?|tees?\b/g, "tshirt")
  .replace(/\b(bag|legging|short|jogger|shoe|sock|top|hoodie)s\b/g, "$1")
  .replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/);
const omit = new Set("show me a an find some get looking for the please i want buy with my available delivery to pin gym".split(" "));
const limits = /\b(under|below|up to|less than|max)\s*(?:rs\.?|₹|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)/i;

export function guideResults(source, query) {
  const input = String(query || "").trim();
  if (!input || input.length > 140) return [];
  const budget = limits.exec(input);
  const amount = budget ? Number(budget[2].replace(/,/g, "")) : Infinity;
  const inclusive = /^(up to|max)$/i.test(budget?.[1] || "");
  const stripped = input.replace(limits, "").replace(/\b\d{6}\b/g, "");
  const size = /\bsize\s+([a-z0-9]+)\b/i.exec(stripped);
  const terms = words(stripped.replace(/\bsize\s+[a-z0-9]+\b/i,"")).filter(s => s && !omit.has(s));
  if ((!terms.length && !size && !budget) || !(amount > 0)) return [];
  const results = [];
  for (const product of source || []) {
    if (!product?.id || !product.name || product.isActive === false) continue;
    const names = new Set(words([product.brand, product.name, product.category, product.gender].filter(Boolean).join(" ")));
    const colors = product.colors?.length ? product.colors : [null];
    const sizes = size ? (product.sizes || []).filter(s => String(s).toLowerCase() === size[1].toLowerCase()) : undefined;
    if (size && !sizes.length) continue;
    const matching = colors.filter(color => {
      const parts = words(color);
      return terms.every(t => colors.some(option => words(option).includes(t)) ? parts.includes(t) : names.has(t));
    });
    if (!matching.length) continue;
    const offer = orderableOffer(product, matching, sizes);
    if (!offer || offer.price > amount || (!inclusive && offer.price === amount)) continue;
    const params = new URLSearchParams();
    if (offer.color) params.set("colour", offer.color);
    if (offer.size) params.set("size", offer.size);
    results.push({ product, offer, href: "/product/" + encodeURIComponent(product.id) + (params.size ? "?" + params : "") });
    if (results.length === 12) break;
  }
  return results;
}
