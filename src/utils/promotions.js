// Public merchandising has no checkout authority. Keep routes, filtering and
// measurement independent from the shopper's identity and current basket.
export const publicCampaignId = id => typeof id === "string" && /^[0-9a-f]{24}$/i.test(id);

export function brandStorePath(name) {
  if (typeof name !== "string") return "/brands";
  const key = name.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
  if (!key || key.length > 100 || /^\.{1,2}$|[\\/\x00-\x1f\x7f]/.test(key)) return "/brands";
  return "/brands/store/" + encodeURIComponent(key);
}

export function placementParams(search, collection = "") {
  const params = new URLSearchParams(search);
  if (Number(params.get("page")) > 1 || params.getAll("category").length > 1 ||
      params.getAll("brandKey").length + params.getAll("brand").length > 1 ||
      params.getAll("search").length > 1) return null;
  const brand = (params.get("brandKey") || params.get("brand") || "").trim();
  const category = (collection || params.get("category") || "").trim();
  const q = (params.get("search") || "").trim();
  if ((!params.has("brandKey") && brand.includes(",")) || category.includes(",")) return null;
  // Suppress search promotions on terms resembling contact details or URLs.
  if ([q, category, brand].some(value => value.length > 100 ||
      /[@:/\r\n]|\d{6}/.test(value) || value.replace(/\D/g, "").length >= 8)) return null;
  const placement = q ? "search" : brand ? "brand" : category ? "category" : "";
  return placement ? { placement, brand, category, q } : null;
}

export function promotionMedia(value) {
  if (typeof value !== "string" || /[\s\\<>\x00-\x1f]/.test(value)) return "";
  if (/^\/(?!\/)/.test(value)) return value;
  if (!/^https:\/\//i.test(value)) return "";
  try {
    const url = new URL(value);
    return url.username || url.password ? "" : url.href;
  } catch { return ""; }
}

export function activeCampaigns(rows, now, canShop) {
  if (!Array.isArray(rows)) return [];
  const seen = new Set();
  const live = [];
  for (const row of rows) {
    if (!publicCampaignId(row?._id) || seen.has(row._id) || !Array.isArray(row.products) ||
        typeof row.brand !== "string" || !row.brand.trim() ||
        typeof row.headline !== "string" || !row.headline.trim() ||
        row.endsAt != null && !(Date.parse(row.endsAt) > now) ||
        row.startsAt != null && !(Date.parse(row.startsAt) <= now)) continue;
    const products = row.products.filter(p => p && p.id && typeof p.name === "string" && p.name &&
      (!p.brand || typeof p.brand === "string" &&
        p.brand.trim().normalize("NFC").toLowerCase() === row.brand.trim().normalize("NFC").toLowerCase()) &&
      canShop(p));
    if (!products.length) continue;
    seen.add(row._id);
    live.push({ ...row, products });
  }
  return live;
}

export function promotionMeasurementAllowed(consent, browser) {
  return consent === "granted" && browser && !browser.globalPrivacyControl &&
    browser.doNotTrack !== "1" && browser.doNotTrack !== "yes";
}
