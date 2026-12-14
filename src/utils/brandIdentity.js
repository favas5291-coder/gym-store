export function brandName(value) {
  return typeof value === "string" ? value.normalize("NFC").trim().replace(/\s+/gu, " ") : "";
}

export function brandKey(value) {
  return brandName(value).toLowerCase();
}

export function catalogueBrands(products) {
  const names = new Map();
  for (const product of products) {
    if (product.isActive === false) continue;
    const name = brandName(product.brand);
    if (name && !names.has(brandKey(name))) names.set(brandKey(name), name);
  }
  return [...names].map(([key, name]) => ({ key, name }));
}

export function brandFilterPath(name) {
  const query = name.includes(",") ? "brandKey" : "brand";
  return `/shop?${query}=${encodeURIComponent(query === "brandKey" ? brandKey(name) : name)}`;
}

// RGBA samples from the approved logo. Select a suitable surface for light
// and dark ink. An empty or flat opaque image gets a readable name instead.
export function brandBackdrop(pixels) {
  let sum = 0, ink = 0, light = 0, dark = 255;
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i+3] / 255;
    if (alpha < 0.25) continue;
    const luma = pixels[i] * .2126 + pixels[i+1] * .7152 + pixels[i+2] * .0722;
    sum += luma * alpha;
    ink += alpha;
    dark = Math.min(luma, dark);
    light = Math.max(luma, light);
  }
  if (!ink || (ink > pixels.length / 4 * .95 && light - dark < 72)) return "text";
  return sum / ink >= 148 ? "dark" : "light";
}

export function brandInitial(name) {
  return /^[A-Z]/i.test(name) ? name[0].toUpperCase() : "#";
}

export function directoryRows(rows, query = "", letter = "", order = "alpha") {
  return rows.filter(row => (!letter || brandInitial(row.name) === letter) &&
    brandKey(row.name).includes(brandKey(query)) &&
    (order !== "popular" || row.reviews > 0) && (order !== "recent" || row.since))
    .sort((a, b) => (order === "recent" ? b.since - a.since :
      order === "popular" ? b.reviews - a.reviews : 0) || a.name.localeCompare(b.name));
}
