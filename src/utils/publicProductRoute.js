// Also embedded in the HTML head at build time. Keep this function self-contained.
export function publicProductRoute(pathname, search, collections) {
  const path = pathname.replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(search);
  const detail = /^\/product\/([^/]+)$/.exec(path);
  if (detail) return "/products/" + detail[1] + "?view=detail";
  const category = Object.hasOwn(collections, path) ? collections[path].category : "";
  if (path !== "/" && path !== "/shop" && !category) return null;
  if (path === "/") return "/products?view=cards&placement=home&limit=8";
  // Give each deep link its own cache key in the HTML prefetch and React.
  const page = Math.min(10000, Number.parseInt(params.get("page"), 10));
  const direct = page > 1 ? "&page=" + page : "";
  // Keep combined filters and legacy multi-brand URLs on the richer index.
  const brandParam = params.has("brandKey") ? "brandKey" : "brand";
  if (path === "/shop" && params.getAll(brandParam).length === 1 &&
      [...params.keys()].every(key => key === "page" || key === brandParam)) {
    const brand = params.get(brandParam).normalize("NFC").trim().replace(/\s+/gu, " ");
    if (brand && brand.length <= 100 && !/[\x00-\x1f\x7f]/.test(brand) &&
        (brandParam === "brandKey" || !brand.includes(","))) {
      return "/products?" + new URLSearchParams({view: "cards", limit: "12", brand}) + direct;
    }
  }
  // Rich, multi-select filters and fuzzy search run over the whole search index.
  const filters = [...params.keys()].filter(key => !["page", "gender", "category"].includes(key));
  if (filters.length) return "/products";
  const gender = params.get("gender");
  if (gender && !["Men", "Women", "Unisex"].includes(gender)) return "/products";
  const scope = category || params.get("category");
  // Shop categories may be aliases or departments. Only a known literal can
  // safely use equality on the server; other filters retain catalogue semantics.
  if (scope && !category && !["Compression T-shirt","Joggers","BAG","HYGIENE","CREATINE","Fish Oil","Pre-Workout","SNEAKERS","Tumbler"].includes(scope)) return "/products";
  const query = new URLSearchParams({view: "cards", limit: "12"});
  if (scope) query.set("category", scope);
  if (gender) query.set("gender", gender);
  return "/products?" + query + direct;
}

// Numbered links can start in the middle of a list. Continue with a cursor
// when available, without combining it with the mutually exclusive page.
export function continuationPath(path, entry) {
  const base = path.replace(/&page=\d+$/, "");
  if (entry.cursor) return base + "&after=" + encodeURIComponent(entry.cursor);
  if (entry.nextPage) return base + "&page=" + entry.nextPage;
  return path;
}

// Real links remain available for crawlers and shared or bookmarked slices.
export function listingPageLink(pathname, parameters, number) {
  const query = new URLSearchParams(parameters);
  if (number > 1) query.set("page", String(number));
  else query.delete("page");
  return pathname + (query.size ? "?" + query : "");
}

// Embedded in the document head. This is only a hint. Leave fuzzy ranking,
// variants and the actual visible result set to the shop's search engine.
export function searchPhotoCandidate(rows, search, connection) {
  if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || "") ||
      !Array.isArray(rows) || rows.length > 1000) return;
  const params = new URLSearchParams(search);
  const term = params.get("search")?.trim().toLowerCase();
  if (!term || term.length < 3 || term.length > 80 || [...params].length !== 1) return;
  // The first mobile row holds two cards. Hint at most one local photo.
  let candidate, matches = 0;
  for (const row of rows) {
    if (row?.isActive === false || typeof row?.name !== "string" ||
        !row.name.toLowerCase().includes(term)) continue;
    if (++matches > 2 || candidate?.name === row.name) return;
    candidate ??= row;
  }
  return candidate;
}
