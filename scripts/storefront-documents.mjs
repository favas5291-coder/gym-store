import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PAGES, STOREFRONT_DOCUMENT_ROUTES, DEFAULT_SHARE_IMAGE, cleanText, productBreadcrumbs, productMetadata } from "../src/utils/seoMetadata.js";
import { catalogueBrands, brandFilterPath, directoryRows } from "../src/utils/brandIdentity.js";
import { firstOptions } from "../src/utils/cartUtils.js";
import { productImageSources } from "../src/utils/productImages.js";
import { homeCollections } from "../src/utils/homeCollections.js";
import { featuredProductSizes, productGridSizes, productPhotoAttributes } from "../src/utils/responsiveProductImage.js";
import { filterProducts } from "../src/utils/catalog.js";
import { STOREFRONT_COLLECTIONS, collectionBreadcrumbs, collectionMatchesProduct } from "../src/utils/storefrontCollections.js";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const snapshotFile = path.join(root, "node_modules/.cache/gymdrobe-public-catalogue.json");
const escape = value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
// Only photos are hinted. Names, prices, availability and links come from the current API.
function firstPhotos(products, sizes = productGridSizes) {
  return products.slice(0, 2).flatMap(product => {
    const source = productImageSources(product, firstOptions(product).selectedColor)[0];
    if (!source || !/^https:\/\//.test(source)) return [];
    const { src, srcSet, sizes: responsiveSizes } = productPhotoAttributes(source, sizes);
    return srcSet ? [{ src, srcSet, sizes: responsiveSizes }] : [];
  });
}

function photoPreloads(groups, homepage) {
  if (!groups || !Object.values(groups).some(group => group.length)) return "";
  const json = JSON.stringify(groups).replace(/</g, "\\u003c");
  return `<script>(() => {
    const groups = ${json};
    const params = new URLSearchParams(location.search);
    const key = params.size === 0 ? "" : params.size === 1 && params.has("gender") ? params.get("gender") : null;
    if (key === null || !Object.hasOwn(groups, key)) return;
    for (const photo of groups[key]) {
      const link = document.createElement("link");
      link.rel = "preload";
      link.as = "image";
      link.imageSizes = photo.sizes;
      link.imageSrcset = photo.srcSet;
      link.href = photo.src;
      link.fetchPriority = ${homepage ? '"low"' : '"high"'};
      document.head.append(link);
    }
  })();</script>`;
}
function withoutOpening(template) {
  // Keep the primary stylesheet discoverable when bypassing the Home opening.
  return template.replace(/<!-- home-only:start -->[\s\S]*?<!-- home-only:end -->/g, "")
    .replace(/<script data-home-styles>[\s\S]*?<\/script><noscript>(<link [^>]+>)<\/noscript>/g, "$1");
}

export function metadataHtml(template, metadata) {
  if (!metadata.homepage) template = withoutOpening(template);
  const end = template.toLowerCase().indexOf("</head>");
  if (end < 0) throw new Error("Built storefront head is missing");
  const body = template.slice(end);
  let head = template.slice(0, end)
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, "")
    .replace(/<script\b[^>]*\bid=["']gymdrobe-product-schema["'][^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<link\b[^>]*\brel=["']canonical["'][^>]*>/gi, "")
    .replace(/<meta\b[^>]*>/gi, tag => /\b(?:name|property)\s*=\s*["'](?:description|robots|og:[^"']+|twitter:[^"']+)["']/i.test(tag) ? "" : tag);
  if (!metadata.homepage) {
    head = head.replace(/<script\b[^>]*\bid=["']gymdrobe-site-schema["'][^>]*>[\s\S]*?<\/script>/gi, "");
  }
  if (metadata.photoGroups) {
    head = head.replace(/<meta\b[^>]*name=["']viewport["'][^>]*>/i, tag => tag + photoPreloads(metadata.photoGroups, metadata.homepage));
  }
  const meta = (name, value, property = false) => `<meta ${property ? "property" : "name"}="${name}" content="${escape(value)}" />`;
  const tags = [`<title>${escape(metadata.title)}</title>`, meta("description", metadata.description),
    ...(metadata.robots ? [meta("robots", metadata.robots)] : []),
    ...(metadata.canonical ? [`<link rel="canonical" href="${escape(metadata.canonical)}" />`] : []),
    ...Object.entries({ "og:site_name": "GymDrobe", "og:type": metadata.type, "og:title": metadata.title, "og:description": metadata.description,
      ...(metadata.canonical && { "og:url": metadata.canonical }), "og:image": metadata.image, "og:image:alt": metadata.imageAlt,
      ...(metadata.image.endsWith(DEFAULT_SHARE_IMAGE) && { "og:image:secure_url": metadata.image,
        "og:image:type": "image/png", "og:image:width": "1200", "og:image:height": "630" }) }).map(([name, value]) => meta(name, value, true)),
    ...Object.entries({ "twitter:card": "summary_large_image", "twitter:title": metadata.title, "twitter:description": metadata.description,
      "twitter:image": metadata.image, "twitter:image:alt": metadata.imageAlt }).map(([name,value]) => meta(name,value)),
  ];
  const schemas = [
    ["gymdrobe-product-schema", metadata.schema],
    ["gymdrobe-breadcrumb-schema", metadata.breadcrumbs],
  ];
  for (const [id, schema] of schemas) {
    if (!schema) continue;
    const json = JSON.stringify(schema).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
    tags.push(`<script id="${id}" type="application/ld+json">${json}</script>`);
  }
  if (metadata.shopPreview?.items?.length) {
    const json = JSON.stringify(metadata.shopPreview).replace(/</g, "\\u003c");
    tags.push(`<script id="gymdrobe-shop-preview" type="application/json">${json}</script>`);
  }
  const fallback = metadata.fallback ? `<noscript>${metadata.fallback}</noscript>` : "";
  return head + tags.join("\n") + "\n" + body.replace('<div id="app"></div>', () => `<div id="app"></div>${fallback}`);
}

function collectionLinks(collections) {
  return `<ul>${collections.map(({ route, heading }) =>
    `<li><a href="${escape(route)}">${escape(heading)}</a></li>`,
  ).join("")}</ul>`;
}
export function publicCatalogueSnapshot(origin, products) {
  const site = new URL(origin);
  if (site.protocol !== "https:" || site.origin !== origin || site.username || site.password) throw new Error("Use a public canonical HTTPS origin");
  if (!Array.isArray(products)) throw new Error("The public catalogue is incomplete");
  const entries = [], aliases = new Map(), identifiers = new Set();
  for (const product of products) {
    if (product.isActive === false) continue;
    const metadata = productMetadata(product, origin), id = String(product.id ?? product._id);
    if (identifiers.has(id)) throw new Error("The public catalogue repeats a product identifier");
    identifiers.add(id);
    const routes = new Set([id]);
    for (const alias of [product.slug, product.legacyId]) {
      if (alias != null && /^[A-Za-z0-9_-]{1,200}$/.test(String(alias))) routes.add(String(alias));
    }
    const photoGroups = { "": firstPhotos([product], "(max-width: 700px) 100vw, (max-width: 1100px) 54vw, 48vw") };
    const breadcrumbs = productBreadcrumbs(origin, metadata.canonical, product);
    for (const route of routes) {
      if (aliases.has(route) && aliases.get(route) !== id) throw new Error("Two products share a public route");
      if (aliases.has(route)) continue;
      aliases.set(route, id); entries.push({ route: `/product/${route}`, metadata: { ...metadata, breadcrumbs, photoGroups } });
    }
  }
  const collections = Object.entries(STOREFRONT_COLLECTIONS).flatMap(([route, collection]) => {
    const members = products.filter(product => collectionMatchesProduct(collection, product));
    const links = members.map(product => ({
      route: `/product/${encodeURIComponent(String(product.id ?? product._id))}`,
      heading: cleanText(product.name) || "Product",
    }));
    return links.length ? [{ route, ...collection, links, photoGroups: { "": firstPhotos(filterProducts(members)) } }] : [];
  });
  const {lead, available} = homeCollections(products);
  const homePhotos = {"": firstPhotos([...new Set([...lead, ...available])], featuredProductSizes)};
  const shopPhotos = { "": firstPhotos(filterProducts(products)) };
  for (const gender of ["Men", "Women", "Unisex"]) shopPhotos[gender] = firstPhotos(filterProducts(products, {gender}));
  const shopPreview = filterProducts(products).slice(0, 2).map(product => ({
    name: cleanText(product.name) || "Product",
    path: `/product/${encodeURIComponent(String(product.id ?? product._id))}`,
    image: productImageSources(product, firstOptions(product).selectedColor).find(url => url.startsWith("https://")) || "",
  }));
  // Keep the no-script shop document bounded as the catalogue grows. The
  // sitemap and scoped collection documents retain their complete link lists.
  const shopLinks = entries
    .filter(({ route, metadata }) => origin + route === metadata.canonical)
    .slice(0, 48)
    .map(({ route, metadata }) => ({ route, heading: metadata.schema.name }));
  const brandLinks = directoryRows(catalogueBrands(products)).map(({ name }) => ({
    route: brandFilterPath(name), heading: name,
  }));
  return { version: 1, brandLinks, origin, observedAt: new Date().toISOString(), entries, collections, homePhotos, shopPhotos, shopPreview, shopLinks };
}
// Deliver useful direct links and the responsive opening artwork in the
// first response. These share the interactive rail's exact layout classes.
// The saved homepage never embeds live offers or depends on a Render probe.
function savedEntrance() {
  const studio = "/media/campaign/women-hoodie";
  const track = "/media/campaign/men-hoodie";
  const art = (src, lead) => `<img alt="" width="736" height="736" src="${src}-736.webp?v=3"
    srcset="${src}-432.webp?v=3 432w, ${src}-736.webp?v=3 736w"
    sizes="(max-width: 700px) ${lead ? 91 : 9}vw, (max-width: 1023px) 47vw, 33vw"
    fetchpriority="${lead ? "high" : "low"}" loading="${lead ? "eager" : "lazy"}">`;
  return `<div class="od-root" data-saved-entrance>
    <div class="od-banner" style="justify-content:center;min-height:44px">Browse only · Ordering is temporarily paused</div>
    <header class="market-header market-saved">
      <div class="market-main">
        <a href="/" class="market-logo"><img width="720" height="134" src="/brand/gymdrobe-wordmark-green.webp" alt="GymDrobe"></a>
        <nav class="market-links"><a href="/categories">Categories</a><a href="/brands">Brands</a><a href="/shop">Catalogue</a><a href="/shipping-and-returns.html">Shipping &amp; returns</a><a href="/help">Help</a></nav>
        <a href="/shop" class="od-search" style="white-space:nowrap;overflow:hidden;font-size:13px">Search products and brands</a>
        <a href="/categories" class="market-shop">Shop ⌄</a>
        <a href="/shop" class="market-open">All products</a>
      </div>
      <nav class="market-departments"><div><a href="/shop?search=leggings">Leggings</a><a href="/collections/compression-t-shirts">Compression T-shirts</a><a href="/collections/gym-joggers">Gym joggers</a><a href="/collections/gym-bags">Gym bags</a><a href="/shop">All products</a></div></nav>
      <nav class="market-edits"><a href="/" aria-current="page">All</a><a href="/collections/compression-t-shirts">Compression</a><a href="/collections/gym-joggers">Joggers</a><a href="/collections/gym-bags">Gym bags</a></nav>
    </header>
    <section class="gd-editorial" aria-label="Workout collections">
      <div class="gd-ribbon">✧ THE WORKOUT EDIT ✧</div>
      <div class="gd-rail-frame"><div class="gd-rail">
        <a class="gd-story berry" href="/shop?search=leggings">${art(studio, true)}
          <div class="gd-story-lockup">Studio <i>edit</i></div>
          <div class="gd-story-caption"><div><small>Studio collection</small><strong>Move freely</strong></div><span>Explore →</span></div></a>
        <a class="gd-story pine" href="/collections/gym-joggers">${art(track, false)}
          <div class="gd-story-lockup">Track <i>edit</i></div>
          <div class="gd-story-caption"><div><small>Training collection</small><strong>Built for reps</strong></div><span>Explore →</span></div></a>
        <a class="gd-story copper" href="/collections/compression-t-shirts">
          <picture><source media="(min-width:701px)" srcset="/media/campaign/hero-mobile.webp"><img alt="" style="width:100%;height:100%;object-fit:cover" src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="></picture>
          <div class="gd-story-lockup">Training <i>lab</i></div>
          <div class="gd-story-caption"><div><small>Compression T-shirts</small><strong>Close fit</strong></div><span>Explore →</span></div></a>
      </div></div>
    </section>
  </div>`;
}

export async function writeStorefrontDocuments({ directory = path.join(root, "dist"), snapshot, template } = {}) {
  if (snapshot?.version !== 1 || !Array.isArray(snapshot.entries)) throw new Error("Regenerate the public catalogue before the website build");
  template ??= await fs.readFile(path.join(directory, "index.html"), "utf8");
  const browseOnly = snapshot.navigationOnly === true;
  if (browseOnly) {
    // Set the mode synchronously before Vite preloads or the app can fetch any
    // shopping data. This covers deep links, the 404 and the shared SPA shell.
    if (!/<head\b[^>]*>/i.test(template)) throw new Error("Missing storefront head.");
    template = withoutOpening(template).replace(/<head\b[^>]*>/i,
      "$&<script>window.__GYMDROBE_NAVIGATION_ONLY__ = true;</script>");
  }
  const documents = new Map();
  const collectionDocs = snapshot.collections || [];
  const defaultPreview = {
    type: "website", image: new URL(DEFAULT_SHARE_IMAGE, snapshot.origin).href, imageAlt: "GymDrobe wordmark",
  };
  const categoryLinks = collectionDocs.length
    ? `<h2>Shop by category</h2>${collectionLinks(collectionDocs)}`
    : "";
  const products = snapshot.shopLinks?.length
    ? `<h2>Shop products</h2>${collectionLinks(snapshot.shopLinks)}`
    : "";
  const app = '<a href="/install">Install the GymDrobe web app</a>';
  const shop = '<a href="/shop">Shop GymDrobe</a>';
  const brands = '<a href="/brands">Shop by brand</a>';
  const fallbacks = {
    "/": `<h1>GymDrobe</h1><p>${escape(PAGES["/"].description)}</p><p>${shop} · ${brands} · ${app} · <a href="/about.html">About GymDrobe</a> · <a href="/fit-guide.html">T-shirt fit guide</a></p>${categoryLinks}`,
    "/shop": `<h1>Shop GymDrobe</h1><p>${escape(PAGES["/shop"].description)}</p><p>${brands}</p>${categoryLinks}${products}`,
    "/brands": `<h1>Shop by brand</h1><p>${escape(PAGES["/brands"].description)}</p>${collectionLinks(snapshot.brandLinks || [])}<p>${shop}</p>`,
    "/install": `<h1>Install the GymDrobe web app</h1><p>${escape(PAGES["/install"].description)}</p><ul><li>On iPhone or iPad, open GymDrobe in Safari and choose Add to Home Screen in the Share menu.</li><li>On Android, open GymDrobe in Chrome and choose Install app or Add to Home screen in the browser menu.</li></ul><p>${shop}</p>`,
    "/offers": `<h1>GymDrobe Offers</h1><p>${escape(PAGES["/offers"].description)}</p><p>${shop}</p>`,
    "/help": `<h1>GymDrobe Shopping Help</h1><p>${escape(PAGES["/help"].description)}</p><p><a href="/shipping-and-returns.html">Shipping and returns</a></p>`,
  };
  for (const route of STOREFRONT_DOCUMENT_ROUTES) {
    documents.set(route, {
      ...PAGES[route], ...defaultPreview, canonical: snapshot.origin + route,
      robots: "index, follow", homepage: route === "/", fallback: `<main>${fallbacks[route]}</main>`,
      ...(route === "/" && { photoGroups: snapshot.homePhotos }),
      ...(route === "/shop" && !browseOnly && { photoGroups: snapshot.shopPhotos, shopPreview: { observedAt: snapshot.observedAt, items: snapshot.shopPreview } }),
    });
  }
  for (const collection of collectionDocs) {
    const { route, heading, description, title, links } = collection;
    if (!Object.hasOwn(STOREFRONT_COLLECTIONS, route)) throw new Error("Invalid collection document path");
    documents.set(route, {
      ...defaultPreview, title, description, photoGroups: collection.photoGroups, canonical: snapshot.origin + route,
      robots: "index, follow", breadcrumbs: collectionBreadcrumbs(snapshot.origin, route, collection),
      fallback: `<main><nav aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/shop">Shop</a></nav><h1>${escape(heading)}</h1><p>${escape(description)}</p>${collectionLinks(links)}</main>`,
    });
  }
  const shoppingHint = browseOnly ? "Ordering is temporarily paused." : "Enable JavaScript to see current prices, stock and purchase options.";
  for (const entry of snapshot.entries) {
    if (!/^\/product\/[A-Za-z0-9_-]{1,200}$/.test(entry.route) || entry.metadata?.canonical?.startsWith(snapshot.origin + "/product/") !== true) throw new Error("Invalid catalogue document path");
    const { schema } = entry.metadata;
    const image = schema.image?.[0];
    documents.set(entry.route, {
      ...entry.metadata, robots: "index, follow",
      fallback: `<main><nav aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/shop">Shop</a></nav><h1>${escape(schema.name)}</h1>${image ? `<img src="${escape(image)}" alt="${escape(schema.name)}">` : ""}<p>${escape(schema.description)}</p><p>${shoppingHint}</p><a href="/shop">Shop GymDrobe</a></main>`,
    });
  }
  const shell = { ...defaultPreview, title: "GymDrobe", description: "GymDrobe fitness shopping." };
  await fs.writeFile(path.join(directory, "storefront-shell.html"), metadataHtml(template, shell), "utf8");
  const missing = {
    ...shell, title: "Page Not Found | GymDrobe", description: "This GymDrobe page could not be found.",
    robots: "noindex, follow", fallback: '<main><h1>Page not found</h1><a href="/">Visit GymDrobe</a></main>',
  };
  await fs.writeFile(path.join(directory, "404.html"), metadataHtml(template, missing), "utf8");

  for (const [route, metadata] of documents) {
    // Extensionless HTML files are served by the existing Vercel filesystem
    // handler, with an explicit HTML response type for these document routes.
    const filename = route === "/" ? path.join(directory, "index.html") : path.join(directory, route.slice(1));
    await fs.mkdir(path.dirname(filename), { recursive: true });
    let html = metadataHtml(template, metadata);
    if (browseOnly && route === "/") {
      html = html.replace('<div id="app"></div>', () => '<div id="app">' + savedEntrance() + '</div>');
    }
    await fs.writeFile(filename, html, "utf8");
  }
  return documents.size;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const snapshot = JSON.parse(await fs.readFile(snapshotFile, "utf8"));
  const count = await writeStorefrontDocuments({ snapshot });
  console.log(`Built ${count} public HTML metadata documents. Mutable offers remain API-derived.`);
}
