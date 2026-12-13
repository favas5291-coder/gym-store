// Only answers what the brand reported. This never changes sellable quantity.
export function previewStatus(product, color, size, now = Date.now()) {
  const data = product.previewStatus;
  const all = data?.expires > now && Array.isArray(data.options) ? data.options : [];
  const matches = all.filter(o => (!color || o.color === color) && (!size || o.size === size));
  const sold = matches.length > 0 && matches.every(o => o.state === "sold");
  const allSold = sold && all.every(o => o.state === "sold");
  // Older cached responses can contain calculations. Only a live listing
  // can supply a retail price, even when source stock was observed.
  const label = sold ? "Out of stock" : "Currently unavailable";
  return { label, stock: "", sold, matches, allSold };
}
