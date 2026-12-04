import previews from "./cataloguePhotoPreviews.json" with { type: "json" };

export const productGridSizes = "(max-width: 600px) calc(50vw - 16px), (max-width: 1100px) 33vw, 300px";
export const featuredProductSizes = "(max-width: 700px) calc(50vw - 16px), (max-width: 1100px) 31vw, 19vw";
export const homeCategorySizes = "(max-width: 700px) calc(50vw - 16px), 25vw";

const widths = [96, 160, 240, 320, 360, 480, 640, 720, 900, 1200, 1600];
const onlyParams = (url, allowed) => [...url.searchParams.keys()].every(key => allowed.includes(key));
const withWidth = (url, key, value) => {
  const candidate = new URL(url);
  candidate.searchParams.set(key, value);
  return candidate.href;
};

function photoService(source) {
  let url;
  try { url = new URL(source); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return null;

  if (url.origin === "https://store.wellversed.in" && url.pathname === "/_next/image" &&
      onlyParams(url, ["url", "w", "q"])) {
    const nested = url.searchParams.get("url");
    if (!nested?.startsWith("https://cdn.shopify.com/s/files/")) return null;
    return photoService(nested);
  }

  if ((/^\/cdn\/shop\/(files|products)\//.test(url.pathname) ||
        (url.hostname === "cdn.shopify.com" && url.pathname.startsWith("/s/files/"))) &&
      onlyParams(url, ["v", "width", "height", "crop", "format"])) {
    const saved = Number(url.searchParams.get("width")) || 1600;
    if (!Number.isSafeInteger(saved) || saved < 1 || saved > 5760) return null;
    url.searchParams.delete("crop");
    url.searchParams.delete("height");
    return { max: saved, resize: w => withWidth(url, "width", w), zoom: withWidth(url, "width", 2000) };
  }

  if (url.origin === "https://images.puma.com" && !url.search) {
    const match = url.pathname.match(/^\/image\/upload\/f_auto,q_auto,b_rgb:[a-f0-9]{6},w_(\d+),h_\1\/global\//i);
    if (match) {
      const resize = w => url.href.replace(/,w_\d+,h_\d+\//, `,w_${w},h_${w}/`);
      return { max: Number(match[1]), resize, zoom: source };
    }
  }

  if (url.origin === "https://assets.adidas.com" && !url.search) {
    const match = url.pathname.match(/^\/images\/h_(\d+),f_auto,q_auto,fl_lossy,c_fill,g_auto\//);
    if (match) {
      const resize = w => url.href.replace(match[0], `/images/w_${w},f_auto,q_auto,fl_lossy/`);
      return { max: Number(match[1]), resize, zoom: resize(Number(match[1])) };
    }
  }

  if (url.origin === "https://images.meesho.com" && onlyParams(url, ["width"]) &&
      /^\/images\/products\/\d+\/\w+_512\.avif$/.test(url.pathname)) {
    const resize = w => {
      const candidate = new URL(url);
      candidate.pathname = candidate.pathname.replace(/_512\.avif$/, `_${w}.avif`);
      return withWidth(candidate, "width", w);
    };
    return { widths: [128, 256, 512], max: 512, resize, zoom: resize(512) };
  }

  if (url.origin === "https://dymatize.imgix.net" && onlyParams(url, ["ar", "auto", "fit", "ixlib", "w"])) {
    const saved = Number(url.searchParams.get("w")) || 1600;
    if (!Number.isSafeInteger(saved) || saved < 1 || saved > 5760) return null;
    url.searchParams.delete("ar");
    url.searchParams.set("fit", "max");
    return { max: saved, resize: w => withWidth(url, "w", w), zoom: withWidth(url, "w", saved) };
  }
  return null;
}

// Some legacy supplement records stored the same public JPEG link twice
// without a separator. Keep signed, nested and distinct URLs untouched.
function catalogueSource(source) {
  if (typeof source !== "string" || !/^https:\/\/img\d+\.hkrtcdn\.com\//.test(source)) return source;
  const repeatedAt = source.indexOf("https://", 8);
  if (repeatedAt < 0) return source;
  const first = source.slice(0, repeatedAt);
  return source.slice(repeatedAt) === first && /_o\.jpg$/i.test(first) ? first : source;
}

export function productZoomSource(value) {
  const source = catalogueSource(value);
  return photoService(source)?.zoom || source;
}

// The same attributes drive parser preloads, the carousel warmup and the img.
// Only opt-in zoom uses the larger original. Opaque and signed URLs stay intact.
export function productPhotoAttributes(value, sizes = productGridSizes) {
  const source = catalogueSource(value);
  const preview = previews[source];
  const service = photoService(source);
  const candidates = new Map();

  if (preview) {
    const [name, , , localWidths, format = "webp"] = preview;
    for (const width of localWidths) candidates.set(width, `/media/catalogue/${name}-${width}.${format}`);
  }

  if (service) {
    const localMax = preview?.[3].at(-1) || 0;
    for (const width of [...(service.widths || widths), service.max]) {
      if (width > localMax && width <= service.max) candidates.set(width, service.resize(width));
    }
  }
  if (!candidates.size) return { src: source, srcSet: undefined, sizes: undefined };
  const fallback = [...candidates.keys()].find(width => width >= 360) || [...candidates.keys()].at(-1);
  return {
    src: candidates.get(fallback),
    srcSet: [...candidates].map(([width, url]) => `${url} ${width}w`).join(", "),
    sizes,
  };
}

export function responsiveProductImage(source) {
  return productPhotoAttributes(source).srcSet || null;
}
