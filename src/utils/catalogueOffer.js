import { getDiscountedPrice } from "./productPricing.js";
import { getVariantStock } from "./cartUtils.js";

export function catalogueOffer(product, matchingColors = product.colors?.length ? product.colors : [null],
  matchingSizes = product.sizes?.length ? product.sizes : [null],
  { minimum = 0, maximum = Infinity, ceiling = Infinity } = {}) {
  // Supplier stock can be displayed without a current right to sell.
  const eligible = product.isActive !== false && !product.catalogueOnly &&
    product.purchaseEligible !== false && product.purchasable !== false &&
    product.delivery?.available !== false;
  const withinBudget = price => price >= minimum && price <= maximum && price < ceiling;
  if (Array.isArray(product.variantPrices) && product.variantPrices.length) {
    let cheapest;
    let cheapestAvailable;
    for (const row of product.variantPrices) {
      if (!Number.isSafeInteger(row?.customerUnitAmount) || row.customerUnitAmount <= 0 ||
        !withinBudget(row.customerUnitAmount / 100) || !matchingColors.includes(row.color || null) || !matchingSizes.includes(row.size || null)) continue;
      if (!cheapest || row.customerUnitAmount < cheapest.customerUnitAmount) cheapest = row;
      if ((!cheapestAvailable || row.customerUnitAmount < cheapestAvailable.customerUnitAmount) &&
          getVariantStock(product, row.size, row.color) > 0) {
        cheapestAvailable = row;
      }
    }
    const row = cheapestAvailable || cheapest;
    if (!row) return null;
    return { price: row.customerUnitAmount / 100, available: eligible && Boolean(cheapestAvailable),
      color: row.color || null, size: row.size || null };
  }
  const price = product.price != null && product.price !== "" && Number.isFinite(Number(product.price))
    ? getDiscountedPrice(product) : null;
  if (price !== null && !withinBudget(price)) return null;
  for (const color of matchingColors) {
    for (const size of matchingSizes) {
      if (getVariantStock(product, size, color) > 0) return { price, available: eligible && price > 0, color, size };
    }
  }
  return { price, available: false, color: matchingColors[0], size: matchingSizes[0] };
}
