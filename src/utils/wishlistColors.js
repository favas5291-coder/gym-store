// Colour is a device preference. The synced wishlist stays a list of product IDs.
export const wishlistColorsKey = "gymdrobe-wishlist-colors";

function validKey(value) {
  return typeof value === "string" && value.trim() && value.length <= 200 &&
    !Object.hasOwn(Object.prototype, value) && value !== "prototype";
}

export function wishlistColors(rows) {
  const colors = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (validKey(row?.id) && validKey(row.color)) colors.set(row.id, row.color);
  }
  return colors;
}

export function savedColor(product, color) {
  return validKey(color) && Array.isArray(product.colors) && product.colors.includes(color)
    ? color : null;
}

export function colorRows(colors) {
  return Array.from(colors, ([id, color]) => ({ id, color }));
}
