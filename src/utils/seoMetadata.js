import { isProductImageSource, colorPhotoSources } from "./productImages.js";
import { orderableOffer } from "./productPurchase.js";
import { getTotalStock } from "./cartUtils.js";
import { getDiscountedPrice } from "./productPricing.js";
import { collectionPathForCategory } from "./storefrontCollections.js";

export const DEFAULT_DESCRIPTION = "Shop gym clothing, workout apparel and fitness accessories at GymDrobe. Find the right gear for every workout. Explore GymDrobe online.";
export const DEFAULT_SHARE_IMAGE = "/gymdrobe-share-v2.png";
export const PAGES = {
  "/": { title: "GymDrobe | Gym Wear, Workout Clothing & Fitness Gear", description: DEFAULT_DESCRIPTION },
  "/shop": { title: "Shop Gym Clothing & Workout Essentials | GymDrobe", description: "Explore gym clothing, shoes, bags and workout essentials at GymDrobe. Browse products, compare options and find gear for your next workout." },
  "/brands": { title: "Shop Fitness Brands | GymDrobe", description: "Browse fitness brands on GymDrobe. Search by name or choose a letter to explore each brand’s gym clothing, accessories and workout essentials." },
  "/offers": { title: "Offers & Coupons | GymDrobe", description: "Explore current GymDrobe offers on gym clothing and workout essentials." },
  "/help": { title: "Shopping Help | GymDrobe", description: "Find help with shopping, delivery, payments and orders at GymDrobe." },
  "/install": { title: "GymDrobe App | Add to Your Home Screen", description: "Install the GymDrobe web app from your browser on iPhone, iPad or Android. Shop fitness gear and access your wishlist, bag and orders." },
};
export const STOREFRONT_DOCUMENT_ROUTES = Object.keys(PAGES);

// Listing controls create alternate views of the same catalogue. Analytics
// parameters and unknown keys do not change the result set.
export const LISTING_FILTER_KEYS = [
  "availability", "brand", "brandKey", "category", "collection", "color", "department",
  "discount", "gender", "literal", "maxPrice", "minPrice", "need", "page", "rating", "refine",
  "search", "size", "sort", "subcategory", "workout",
];

export function listingFilters(query) {
  return LISTING_FILTER_KEYS.filter(key => query.has(key));
}

// A direct lookup can settle before the full catalogue is requested. Its
// 404 must override both build-time metadata and cards cached from Shop.
export function productSeoState(identifier, catalog, publicRoute, catalogReady) {
  const matches = item => item && item.isActive !== false && identifier &&
    [item.id, item._id, item.legacyId, item.slug].some(key =>
      key != null && String(key) === identifier);
  if (publicRoute?.direct) {
    if (publicRoute.error?.status === 404) return { product: null, missing: true };
    if (!publicRoute.ready || publicRoute.error) return { product: null, missing: false };
    const product = publicRoute.rows.find(matches);
    return { product, missing: !product };
  }
  const product = catalog.find(matches);
  return { product, missing: catalogReady && !product };
}

// Use only settled API data. Never freeze an offer into a build snapshot
// or infer a purchasable variant from aggregate supplier stock.
export function liveProductOffer(product, url) {
  if (!product || product.isActive === false || product.catalogueOnly || product.cardSummary ||
      product.purchasable === false || product.purchaseEligible === false ||
      product.delivery?.available === false || product.price == null || product.price === "" ||
      !Number.isFinite(Number(product.price)) || Number(product.price) < 0) return;
  const rows = Array.isArray(product.variantPrices) ? product.variantPrices : [];
  if (rows.some(row => !Number.isSafeInteger(row?.customerUnitAmount) ||
      row.customerUnitAmount <= 0 || row.customerUnitAmount !== rows[0]?.customerUnitAmount)) return;
  const price = getDiscountedPrice(product);
  if (!Number.isFinite(price) || price <= 0) return;
  const inStock = getTotalStock(product) > 0;
  if (inStock && !orderableOffer(product)) return;
  return {
    "@type": "Offer", url, priceCurrency: "INR", price,
    availability: inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
  };
}

export function cleanText(value) {
  return typeof value === "string" ? value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : "";
}
export function getImages(product, origin) {
  const colors = Array.isArray(product.colors) ? product.colors : [];
  const sources = [product.image, ...(Array.isArray(product.images) ? product.images : []),
    ...colors.flatMap(color => colorPhotoSources(product, color))];
  return [...new Set(sources.flatMap(source => {
    if (!isProductImageSource(source)) return [];
    try {
      const url = new URL(source.trim(), origin);
      return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? [url.href] : [];
    } catch { return []; }
  }))];
}
export function productMetadata(product, origin) {
  const id = String(product?.id ?? product?._id ?? "");
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new Error("Invalid public product identifier");
  const name = cleanText(product.name) || "Product";
  const description = cleanText(product.description).slice(0, 5000) || `Explore ${name} at GymDrobe. View available options, pricing and stock.`;
  const canonical = `${origin}/product/${encodeURIComponent(id)}`;
  const images = getImages(product, origin);
  const schema = { "@context": "https://schema.org", "@type": "Product", name, description, url: canonical,
    ...(images.length ? { image: images } : {}),
    ...(cleanText(product.brand) ? { brand: { "@type": "Brand", name: cleanText(product.brand) } } : {}),
    ...(cleanText(product.sku) ? { sku: cleanText(product.sku) } : {}) };
  // Build snapshots intentionally omit mutable price, stock, shipping and return
  // offers. The existing client adds those from its fresh authoritative API read.
  return { title: `${name} | GymDrobe`, description: description.slice(0, 160), canonical, type: "product",
    image: images[0] || new URL(DEFAULT_SHARE_IMAGE, origin).href, imageAlt: images.length ? name : "GymDrobe wordmark", schema };
}

export function productBreadcrumbs(origin, canonical, product) {
  const category = cleanText(product.category);
  const collection = collectionPathForCategory(category);
  const items = [
    ["Home", origin + "/"],
    ...(collection ? [[category, origin + collection]] : []),
    [cleanText(product.name) || "Product", canonical],
  ];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, item], index) => ({
      "@type": "ListItem",
      position: index + 1,
      name,
      item,
    })),
  };
}
