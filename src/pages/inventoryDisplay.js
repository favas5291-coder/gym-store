// Public availability may be known even when quantity is null.
export const sold = (r) =>
  r.inventory?.options
    ?.filter((v) => v.count === 0)
    .map((v) => [v.color, v.size].filter(Boolean).join(" ") || v.id || "All")
    .join(", ");

export function inventoryPhoto(r, connection) {
  if (r.product?.image) return r.product.image;
  const image = r.source?.images?.[0];
  if (!image || !connection?.origin) return "";
  try {
    const url = new URL(image, connection.origin);
    if (url.protocol !== "https:" || url.username || url.password || url.port)
      return "";
    if (url.origin === connection.origin || url.hostname === "cdn.shopify.com")
      return url.href;
  } catch {
    return "";
  }
  return "";
}

// Share only aggregates, never product details, sourcing URLs or recipients.
export function dailyRows(report) {
  return Object.entries({
    brands: "Connected brands",
    products: "Products monitored",
    published: "Products published",
    prices: "Products repriced",
    stock: "Stock updates",
    restocked: "Products restocked",
    soldOut: "Products sold out",
    variants: "Listing variants updated",
    repaired: "Issues resolved",
    failed: "Failed or partial jobs",
    connectionErrors: "Connection errors",
    attention: "Products needing attention",
  }).map(([key, label]) => ({
    label,
    value: Number.isSafeInteger(report[key]) && report[key] >= 0
      ? report[key].toLocaleString("en-IN")
      : "—",
  }));
}
