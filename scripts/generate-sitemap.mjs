import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { publicCatalogueSnapshot, snapshotFile } from "./storefront-documents.mjs";

import { STOREFRONT_DOCUMENT_ROUTES, cleanText, getImages } from "../src/utils/seoMetadata.js";
import { STOREFRONT_COLLECTIONS, collectionMatchesProduct } from "../src/utils/storefrontCollections.js";

const scriptPath = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(scriptPath), "..");
const publicDirectory = path.join(root, "public");

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function validateSite(value) {
  let site;

  try {
    site = new URL(String(value || "").trim());
  } catch {
    throw new Error(
      "Set VITE_SITE_URL in your frontend .env file.",
    );
  }

  if (
    site.protocol !== "https:" ||
    site.username ||
    site.password ||
    site.pathname !== "/" ||
    site.search ||
    site.hash ||
    ["localhost", "127.0.0.1", "[::1]"].includes(
      site.hostname,
    )
  ) {
    throw new Error(
      "VITE_SITE_URL must be a public HTTPS origin without a path.",
    );
  }

  return site.origin;
}

function validateApi(value) {
  let api;

  try {
    api = new URL(String(value || "").trim());
  } catch {
    throw new Error(
      "Set VITE_API_URL in your frontend .env file.",
    );
  }

  if (
    !["http:", "https:"].includes(api.protocol) ||
    api.username ||
    api.password ||
    api.search ||
    api.hash ||
    api.pathname.replace(/\/+$/, "") !== "/api"
  ) {
    throw new Error("VITE_API_URL must end in /api.");
  }

  return api.href.replace(/\/+$/, "");
}

function productLastModified(value, now) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return "";
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time > now) return "";
  const date = new Date(time).toISOString();
  return date.slice(0, 10) === value.slice(0, 10) ? date : "";
}

export function buildSitemap(origin, products, now = Date.now()) {
  const siteOrigin = validateSite(origin);

  if (!Array.isArray(products)) {
    throw new Error("The product catalog must be an array.");
  }

  const routes = new Map(
    [...STOREFRONT_DOCUMENT_ROUTES, "/shipping-and-returns.html", "/about.html", "/fit-guide.html"].map(route => [route, ""]),
  );

  for (const product of products) {
    if (!product || typeof product !== "object") {
      throw new Error("The catalog contains an invalid product.");
    }

    if (product.isActive === false) {
      continue;
    }

    const id = product.id ?? product._id;

    if (
      !["string", "number"].includes(typeof id) ||
      !String(id).trim()
    ) {
      throw new Error(
        "A catalog product is missing its canonical ID.",
      );
    }

    routes.set(
      `/product/${encodeURIComponent(String(id))}`,
      productLastModified(product.updatedAt, now),
    );
  }

  for (const [route, collection] of Object.entries(STOREFRONT_COLLECTIONS)) {
    if (products.some(product => collectionMatchesProduct(collection, product))) routes.set(route, "");
  }

  if (routes.size > 50000) {
    throw new Error(
      "The catalog exceeds 50,000 URLs and needs multiple sitemaps.",
    );
  }

  const entries = [...routes].map(
    ([route, lastmod]) =>
      `  <url><loc>${escapeXml(`${siteOrigin}${route}`)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`,
  );

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    "</urlset>",
    "",
  ].join("\n");

  if (Buffer.byteLength(xml, "utf8") > 50 * 1024 * 1024) {
    throw new Error("The sitemap exceeds the 50 MB limit.");
  }

  return xml;
}

async function loadEnvironment() {
  for (const filename of [".env.local", ".env"]) {
    try {
      process.loadEnvFile(path.join(root, filename));
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
    }
  }
}

async function writeAtomically(filename, contents) {
  const target = path.join(publicDirectory, filename);
  const temporary = `${target}.${process.pid}.tmp`;

  try {
    await fs.writeFile(temporary, contents, "utf8");
    await fs.rename(temporary, target);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

const network = new Set(["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN",
  "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT"]);
const temporaryDisconnect = error => error?.name === "TimeoutError" || network.has(error?.cause?.code);

// The hosting service can take longer than one request to start. This read
// is idempotent. Never substitute an empty or stale catalogue on failure.
export async function readCatalogue(api, request = fetch, wait = ms =>
  new Promise(resolve => setTimeout(resolve, ms))) {
  const attempts = 3;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const delay = attempt * 5000;
    let response;
    try {
      response = await request(`${api}/products`, {
        signal: AbortSignal.timeout(90000),
        headers: { Accept: "application/json" },
        cache: "no-store",
        redirect: "error",
      });
      if (response.ok) return await response.json();
    } catch (error) {
      if (attempt === attempts || !temporaryDisconnect(error)) throw error;
      console.warn("Temporary catalogue connection failure. Retrying the website build request.");
      await wait(delay);
      continue;
    }
    await response.body?.cancel().catch(() => {});
    const retry = response.headers.get("retry-after");
    const backoff = !retry ? 0 : /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
    if (attempt === attempts || ![502, 503, 504].includes(response.status) ||
        !Number.isFinite(backoff) || backoff > 60000)
      throw new Error(`Product API returned HTTP ${response.status}.`);
    console.warn(`Product API returned HTTP ${response.status}. Retrying the website build request.`);
    await wait(Math.max(delay, backoff));
  }
}

// Only recover public navigation that the current production site still links.
// Never reuse a previous API response, supplier inputs, prices or availability.
export async function buildCatalogue(origin, api, request = fetch, wait) {
  let data;
  try {
    data = await readCatalogue(api, request, wait);
  } catch (error) {
    if (origin !== "https://www.gymdrobe.com" ||
        api !== "https://gym-drobe-backend.onrender.com/api" ||
        (!temporaryDisconnect(error) && !/^Product API returned HTTP (?:402|50[234])\.$/.test(error.message))) throw error;

    const response = await request(origin + "/sitemap.xml", {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw error;
    const xml = await response.text();
    const ids = [...xml.matchAll(/<loc>https:\/\/www\.gymdrobe\.com\/product\/([a-f0-9]{24})<\/loc>/g)]
      .map(match => match[1]);
    if (!xml.includes("<urlset ") || !xml.trimEnd().endsWith("</urlset>") ||
        !ids.length || new Set(ids).size !== ids.length ||
        ids.length !== (xml.match(/<loc>[^<]*\/product\//g) || []).length) {
      throw new Error("Invalid production product sitemap. Keep the previous deployment.");
    }

    const saved = JSON.parse(await fs.readFile(path.join(root, "scripts/public-directory.json"), "utf8"));
    const byId = new Map(saved.map(row => [row.id, row]));
    if (byId.size !== saved.length) throw new Error("Duplicate saved product ID.");
    const items = ids.map(id => {
      const row = byId.get(id);
      const name = cleanText(row?.name);
      const image = getImages({ image: row?.image }, origin)[0];
      if (!name || !image || !["https://cdn.shopify.com", "https://images.meesho.com"].includes(new URL(image).origin)) {
        throw new Error("Incomplete saved directory. Keep the previous deployment.");
      }
      // publicCatalogueSnapshot rejects alias collisions before either file is written.
      const slug = typeof row.slug === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(row.slug) ? row.slug : "";
      return { id, name, brand: cleanText(row.brand), image, category: cleanText(row.category),
        ...(slug && slug !== id ? { slug } : {}) };
    });
    const products = items.map(item => ({
      ...item, description: `Browse ${item.name} on GymDrobe.`,
    }));
    console.warn("Catalogue offline. Building a browse-only directory from published links.");
    return { data: { products }, directory: { navigationOnly: true, items } };
  }
  return { data, directory: { navigationOnly: false, items: [] } };
}

export function buildSnapshot(origin, products, navigationOnly) {
  const snapshot = publicCatalogueSnapshot(origin, products);
  if (navigationOnly) {
    snapshot.navigationOnly = true;
    snapshot.observedAt = null;
    snapshot.shopPreview = [];
  }
  return snapshot;
}

export async function main() {
  // Stop if the script is not inside the frontend root's scripts folder.
  try {
    await Promise.all([
      fs.access(path.join(root, "package.json")),
      fs.access(path.join(root, "index.html")),
    ]);
  } catch {
    throw new Error(
      "Place this file in the frontend scripts folder beside src and public.",
    );
  }

  await loadEnvironment();

  const origin = validateSite(process.env.VITE_SITE_URL);
  const api = validateApi(process.env.VITE_API_URL);

  const { data, directory } = await buildCatalogue(origin, api);

  if (
    !data ||
    data.success === false ||
    !Array.isArray(data.products)
  ) {
    throw new Error("Unexpected public product API response.");
  }

  if (
    Number(data.totalPages) > 1 ||
    Number(data.pagination?.totalPages) > 1 ||
    data.hasMore === true ||
    data.pagination?.hasMore === true
  ) {
    throw new Error(
      "The product API is paginated. All pages must be fetched before generating the sitemap.",
    );
  }

  const reportedTotal =
    data.totalProducts ??
    data.pagination?.totalProducts ??
    data.total ??
    data.pagination?.total;

  if (
    reportedTotal != null &&
    Number.isFinite(Number(reportedTotal)) &&
    Number(reportedTotal) > data.products.length
  ) {
    throw new Error(
      "The API returned an incomplete catalog.",
    );
  }

  const xml = buildSitemap(origin, data.products);
  const snapshot = buildSnapshot(origin, data.products, directory.navigationOnly);

  const robots = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
  ].join("\n");

  await fs.mkdir(publicDirectory, { recursive: true });
  await writeAtomically("browse-directory.json", JSON.stringify(directory));
  await writeAtomically("sitemap.xml", xml);
  await writeAtomically("robots.txt", robots);
  await fs.mkdir(path.dirname(snapshotFile), { recursive: true });
  await fs.writeFile(snapshotFile, JSON.stringify(snapshot), "utf8");

  console.log(
    "Generated public/sitemap.xml and public/robots.txt.",
  );
  console.log(`Canonical website: ${origin}`);
  console.log(`Saved in: ${publicDirectory}`);
}

export function reportFailure(error) {
  const errorName =
    error && typeof error === "object" ? error.name : undefined;
  const errorMessage =
    error && typeof error === "object" ? error.message : undefined;
  const message =
    error instanceof SyntaxError
      ? "The product API returned invalid JSON."
      : error instanceof TypeError
        ? "Check API configuration and internet connectivity."
        : errorName === "TimeoutError"
          ? "The backend timed out. Please retry."
          : errorMessage || String(error || "An unexpected error occurred.");

  console.error(`Sitemap generation failed: ${message}`);
  process.exitCode = 1;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === scriptPath
) {
  main().catch(reportFailure);
}
