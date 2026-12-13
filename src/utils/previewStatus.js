// Only answers what the brand reported. This never changes sellable quantity.
export function previewStatus(product, color, size, now = Date.now()) {
  const data = product.previewStatus;
  const all = data?.expires > now && Array.isArray(data.options) ? data.options : [];
  const matches = all.filter(o => (!color || o.color === color) && (!size || o.size === size));
  const sold = matches.length > 0 && matches.every(o => o.state === "sold");
  const allSold = sold && all.every(o => o.state === "sold");
  const available = matches.filter(o => o.state === "available");
  const pending = data?.pending === "price" ? "Price verification in progress" :
    data?.pending === "stock" ? "Stock verification in progress" : "Verification in progress";
  const values = matches.map(o => o.estimatePaise);
  const valid = product.catalogueOnly && data?.estimateUntil > now && values.length &&
    values.every(n => Number.isSafeInteger(n) && n > 0);
  const estimate = valid ? Math.min(...values) / 100 : null;
  const from = valid && values.some(v => v !== values[0]);
  const label = estimate != null
    ? "Estimated price " + (from ? "from " : "") + "₹" + estimate.toLocaleString("en-IN")
    : allSold ? "Out of stock" : pending;
  const deferred = matches.length && matches.every(o => o.state === matches[0].state) && matches[0].state;
  const stock = deferred === "preorder" ? "Preorder only at the brand" :
    deferred === "backorder" ? "On backorder at the brand" :
    allSold ? "Sold out at the brand" :
    sold ? "Selected option sold out at the brand" :
    !available.length ? "Checking brand availability" :
    available.length < matches.length ? "Some options in stock at the brand" :
    "In stock at the brand";
  return { estimate, from, label, stock, sold, matches, allSold };
}
