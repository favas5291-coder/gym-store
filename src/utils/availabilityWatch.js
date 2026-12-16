import { getVariantStock } from "./cartUtils.js";
import { purchaseState, purchaseOptions } from "./productPurchase.js";
import { previewStatus } from "./previewStatus.js";

export const watchKey = ({ id, size, color }) => JSON.stringify([String(id), size, color]);

export function validWatches(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(w => w && typeof w.id === "string" && /^[a-z0-9_-]{1,100}$/i.test(w.id) &&
    typeof w.size === "string" && typeof w.color === "string" && typeof w.name === "string");
}

// A missing combination and an expired source observation are both unknown.
export function soldSizes(product, color, now = Date.now()) {
  if (product.colors?.length && !product.colors.includes(color)) return [];
  color = color || "";
  const sizes = purchaseOptions(product.sizes);
  return (sizes.length ? sizes : [""]).filter(size => {
    if (product.catalogueOnly) return previewStatus(product, color, size, now).sold;
    if (product.isActive === false) return false;
    if (product.availabilityOptions?.length) {
      return product.availabilityOptions.some(o => (o.size || "") === size &&
        (o.color || "") === color && o.available === false);
    }
    if (product.purchasable === false || product.purchaseEligible === false) {
      if (product.stockStatus !== "out-of-stock") return false;
    }
    const group = color ? product.variants?.[color] : product.variants;
    const count = size ? group?.[size] : color ? group?.default ?? group : product.stock;
    return count === 0 && getVariantStock(product, size, color) === 0;
  });
}

// A purchase hold or a missing quote can coexist with confirmed supplier stock.
export function unavailableSelection(product, size, color) {
  return product.stockStatus === "out-of-stock" || soldSizes(product, color).includes(size || "")
    ? "Out of stock" : "Temporarily unavailable";
}

export function canAlert(watch, product) {
  return !!product && String(product.id || product._id) === watch.id && !product.catalogueOnly &&
    Number(product.price) > 0 && purchaseState(product, watch.size, watch.color, 1).canBuy;
}
