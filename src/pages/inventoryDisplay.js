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
