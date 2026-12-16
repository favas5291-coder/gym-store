import { unavailableSelection } from "./availabilityWatch.js";
import { catalogueOffer } from "./catalogueOffer.js";
import { getDiscountPercentage, getOriginalPrice } from "./productPricing.js";
import { brandOffer, inr } from "./brandOffer.js";
import { previewStatus } from "./previewStatus.js";
import { buyingInformation, customerSpecifications, productText } from "./productInformation.js";
import { purchaseState } from "./productPurchase.js";
import { reviewStats } from "./reviews.js";

// Shared links contain only public product IDs. Never load URLs supplied by a link.
export function shortlist(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id)))].slice(0, 4);
}

function matching(values, selected) {
  if (selected) return values?.includes(selected) ? [selected] : [];
  return values?.length ? values : [null];
}

// Choose a *single* eligible combination, so that neither the price nor the
// stock can come from another colour/size. Keep preview commitments read-only.
export function comparisonOffer(product, prefs = {}, now = Date.now()) {
  const colors = matching(product.colors, prefs.color);
  const sizes = matching(product.sizes, prefs.size);
  if (!colors.length || !sizes.length) return null;
  if (product.catalogueOnly) {
    const preview = previewStatus(product, prefs.color, prefs.size, now);
    return {
      price: preview.price,
      label: preview.price ? preview.label : "—",
      available: false, stock: preview.availability,
      discount: preview.deal?.badge && preview.deal.percent > 0 ? preview.deal.percent : 0,
    };
  }
  const offer = catalogueOffer(product, colors, sizes);
  if (!(offer?.price > 0)) return null;
  const { price, color, size } = offer;
  const available = !!offer.available && product.purchasable !== false &&
    purchaseState(product, size, color, 1).canBuy;
  const deal = brandOffer(product, size, color, price, now);
  const percent = deal
    ? (deal.badge ? deal.percent : 0)
    : getOriginalPrice(product, size, color) > price
      ? Math.floor(getDiscountPercentage(product, size, color)) : 0;
  return {
    price, available,
    label: inr(Math.round(price * 100)),
    selectedColor: color, selectedSize: size,
    discount: percent,
    until: deal?.until,
    stock: available ? "In stock" : unavailableSelection(product, size, color),
  };
}

export function comparisonRows(products, offers, brandReviews = {}) {
  const maps = products.map((product, index) => {
    const offer = offers[index];
    const info = buyingInformation(product);
    const rating = reviewStats(product);
    const external = brandReviews[product.id];
    const details = [
      ["Price", offer?.label || "—"],
      ["Availability", offer?.stock || "Unavailable"],
      ["Discount", offer?.discount > 0 ? offer.discount + "% off" : ""],
      ["GymDrobe reviews", rating.count ? rating.rating + " ★ · " + rating.count + (rating.count === 1 ? " review" : " reviews") : "No reviews"],
      ["Brand reviews", external?.count > 0 && external.rating > 0 && external.rating <= 5
        ? external.rating + " ★ · " + external.count + " via " + external.source : ""],
      ...customerSpecifications(product)
        .filter(([key]) => !/^(product code|product sku)$/i.test(key))
        .map(([key, value]) => [key.replace(/^Available /,"Listed "), value]),
      ["Delivery", info.deliveryUnavailable ? "Unavailable" : info.estimate || info.transit || "Check PIN code on product page"],
      ["Returns", [info.returns, ...info.returnDetails].join(" ")],
    ];
    const map = new Map();
    for (const [name, value] of details) {
      const key = name.toLowerCase();
      if (!map.has(key)) map.set(key, { name, value });
    }
    return map;
  });
  const labels = new Set(maps.flatMap(map => [...map.keys()]));
  return [...labels].map(key => {
    const values = maps.map(map => map.get(key)?.value || "");
    const label = maps.find(map => map.has(key)).get(key).name;
    const different = new Set(values.map(value => value.toLowerCase())).size > 1;
    return { key, label, values, different };
  }).filter(row => row.values.some(Boolean));
}

const activities = {
  "Gym training": /\b(gym|training|workouts?|lifting|weightlifting)\b/i,
  Running: /\b(run|running|jogging|marathon|runner)\b/i,
  Bodybuilding: /\b(bodybuilding|weightlifting|lifting|strength training)\b/i,
  Yoga: /\byoga\b/i,
  "Everyday wear": /\b(everyday|daily wear|casual|lifestyle|loungewear)\b/i,
  "Home workouts": /\b(home gym|home workouts?|home fitness|at home)\b/i,
};
export const activityChoices = Object.keys(activities);

export function recommend(products, prefs) {
  const criteria = ["material", "fit", "features"].map(key => productText(prefs[key]).toLowerCase());
  const matches = [];
  for (const product of products) {
    if (product.isActive === false || product.brandNeedsReview || !product.name ||
        (prefs.brand && product.brand !== prefs.brand)) continue;
    const offer = comparisonOffer(product, prefs);
    if (!offer?.available || (prefs.budget && offer.price > Number(prefs.budget))) continue;
    const specs = customerSpecifications(product);
    const attribute = pattern => specs.filter(([key]) => pattern.test(key)).map(([,v]) => v).join(" ").toLowerCase();
    const material = attribute(/material|fabric|composition/i);
    const fit = attribute(/^fit|garment fit|cut$/i);
    const text = [product.name, product.category, product.subcategory,
      ...(product.tags || []), ...(product.highlights || []),
      ...specs.filter(([k]) => k !== "Brand").map(([,v]) => v),
    ].map(productText).join(" ").toLowerCase();
    if ((criteria[0] && !material.includes(criteria[0])) ||
        (criteria[1] && !(fit || product.name.toLowerCase()).includes(criteria[1])) ||
        (criteria[2] && !text.includes(criteria[2])) ||
        (prefs.activity && !activities[prefs.activity]?.test(text))) continue;
    const verified = reviewStats(product).reviews.filter(review => review.verified === true);
    const rating = verified.length ? verified.reduce((sum, r) => sum + Number(r.rating), 0) / verified.length : 0;
    if (prefs.reviewed && rating < 4) continue;
    const reasons = [
      prefs.budget && "Within budget",
      [offer.selectedColor, offer.selectedSize].filter(Boolean).join(" · ") || "In stock",
      criteria[1] && "Matches your fit",
      criteria[0] && "Matches your material",
      verified.length > 0 && rating.toFixed(1) + " ★ from " + verified.length +
        " verified GymDrobe " + (verified.length === 1 ? "buyer" : "buyers"),
    ].filter(Boolean);
    matches.push({ product, offer, reasons, rating });
  }
  return matches.sort((a,b) => b.rating - a.rating || a.offer.price - b.offer.price).slice(0,6);
}
