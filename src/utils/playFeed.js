import { productVideo } from "./productVideo.js";

const label = value => typeof value === "string" ? value.trim() : "";

export function playClips(products) {
  const seen = new Set();
  const clips = [];
  for (const product of products || []) {
    if (!product?.id || !label(product.name) || product.isActive === false || product.brandNeedsReview) continue;
    const id = String(product.id);
    if (seen.has(id)) continue;
    const media = productVideo(product.videoUrl);
    if (!media) continue;
    seen.add(id);
    clips.push({ product, media, id, brand: label(product.brand), category: label(product.category) });
  }
  return clips;
}

export function playSelection(clips, wishlist, { tab = "For you", category = "", pinned = "" } = {}) {
  const saved = new Set(wishlist.map(p => String(p.id)));
  const brands = new Set(wishlist.map(p => label(p.brand)).filter(Boolean));
  const categories = new Set(wishlist.map(p => label(p.category)).filter(Boolean));
  function score({ product, id, brand, category }) {
    if (tab === "New") return Date.parse(product.createdAt) || 0;
    if (tab === "Popular") return Number(product.reviewCount) || 0;
    return (saved.has(id) ? 4 : 0) + (brands.has(brand) ? 2 : 0) + (categories.has(category) ? 1 : 0);
  }
  const filtered = clips.filter(c => (!category || c.category === category) &&
    (tab !== "Saved" || saved.has(c.id)));
  return filtered.sort((a,b) => Number(b.id === pinned) - Number(a.id === pinned) || score(b) - score(a));
}
