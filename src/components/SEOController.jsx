import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

import { useCatalog } from "../context/CatalogContext.jsx";
import { returnPolicyMarkup } from "../utils/returnPolicy.js";
import { DEFAULT_DESCRIPTION, DEFAULT_SHARE_IMAGE, PAGES, cleanText, getImages, listingFilters, productBreadcrumbs, productMetadata, productSeoState, liveProductOffer } from "../utils/seoMetadata.js";

import { STOREFRONT_COLLECTIONS, collectionBreadcrumbs, collectionMatchesProduct, collectionPathForCategory } from "../utils/storefrontCollections.js";

function setMeta(name, content, property = false) {
  const attribute = property ? "property" : "name";

  const selector = `meta[${attribute}="${name}"]`;

  const existing = [
    ...document.head.querySelectorAll(selector),
  ];

  let element = existing.shift();

  existing.forEach((duplicate) => duplicate.remove());

  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attribute, name);
    document.head.appendChild(element);
  }

  element.content = content;
}

function removeMeta(name, property = false) {
  const attribute = property ? "property" : "name";

  document.head
    .querySelectorAll(`meta[${attribute}="${name}"]`)
    .forEach((element) => element.remove());
}

function getSiteOrigin() {
  const fallback = window.location.origin;

  try {
    const configured = new URL(
      String(
        import.meta.env.VITE_SITE_URL || fallback,
      ).trim(),
    );

    if (
      ["https:", "http:"].includes(configured.protocol)
    ) {
      return configured.origin;
    }
  } catch {
    // Use the current website if configuration is invalid.
  }

  return fallback;
}

function updateCanonical(url) {
  const links = [
    ...document.head.querySelectorAll(
      'link[rel="canonical"]',
    ),
  ];

  if (!url) {
    links.forEach((link) => link.remove());
    return;
  }

  let link = links.shift();

  links.forEach((duplicate) => duplicate.remove());

  if (!link) {
    link = document.createElement("link");
    link.rel = "canonical";
    document.head.appendChild(link);
  }

  link.href = url;
}

export default function SEOController() {
  const { pathname, search } = useLocation();
  const initialPath = useRef(pathname);
  const initialSchema = useRef(document.getElementById("gymdrobe-product-schema"));
  const homepageSchema = useRef(document.getElementById("gymdrobe-site-schema"));

  const {
    products,
    publicRoute,
    loading,
    loaded,
    error,
  } = useCatalog();

  useEffect(() => {
    const origin = getSiteOrigin();

    const path =
      pathname.replace(/\/+$/, "") || "/";

    const match = path.match(
      /^\/product\/([^/]+)$/,
    );

    let identifier = "";

    try {
      identifier = match
        ? decodeURIComponent(match[1])
        : "";
    } catch {
      // Malformed identifiers cannot match a product.
    }

    const catalog = Array.isArray(products)
      ? products
      : [];

    const catalogReady = loaded && !loading && !error;
    const { product, missing: missingProduct } = match
      ? productSeoState(identifier, catalog, publicRoute, catalogReady)
      : { product: null, missing: false };

    const query = new URLSearchParams(search);
    const filters = listingFilters(query);
    const categoryAlias = path === "/shop" && filters.length === 1 && filters[0] === "category"
      ? collectionPathForCategory(query.get("category"))
      : undefined;
    const collection = Object.hasOwn(STOREFRONT_COLLECTIONS, path) ? STOREFRONT_COLLECTIONS[path] : undefined;
    const emptyCollection = collection && !filters.length && (catalogReady
      ? !catalog.some(product => collectionMatchesProduct(collection, product))
      : publicRoute?.cardPage && publicRoute.ready && !publicRoute.error &&
        !publicRoute.rows.length && !publicRoute.total);
    const page = collection || (Object.hasOwn(PAGES, path) ? PAGES[path] : undefined);
    const filteredListing = (path === "/shop" || collection) && filters.length > 0;

    const isPublicPage = Boolean(page || match);

    const name =
      cleanText(product?.name) || "Product";

    // The initial product HTML is usable during catalogue loading or a failed request.
    // Once the catalogue settles, the fresh result determines indexing and offers.
    if (match && pathname === initialPath.current && !product && !missingProduct &&
        initialSchema.current?.isConnected) return;

    const collectionTitle = /^\/promotions\/[^/]+$/.test(path)
      ? "Featured collection | GymDrobe"
      : /^\/brands\/store\/[^/]+$/.test(path) ? "Brand store | GymDrobe"
      : path === "/play" ? "GymDrobe Play | Training videos"
      : path === "/find-gear" ? "Find your gear | GymDrobe" : "";
    const title = missingProduct
      ? "Product Not Found | GymDrobe"
      : product
        ? `${name} | GymDrobe`
        : collectionTitle || page?.title ||
          (match
            ? "Product | GymDrobe"
            : document.title === "Page Not Found | GymDrobe"
              ? "Page Not Found | GymDrobe"
              : "Your Account & Shopping | GymDrobe");

    const fullDescription = product
      ? cleanText(product.description) ||
        `Explore ${name} at GymDrobe. View available options, pricing and stock.`
      : page?.description || DEFAULT_DESCRIPTION;

    const summary = fullDescription.slice(0, 160);

    const canonicalPath = product
      ? `/product/${encodeURIComponent(
          product.id ?? product._id ?? identifier,
        )}`
      : categoryAlias || path;

    // Keep canonical URLs on the configured website origin.
    const canonicalUrl = new URL(
      `${origin}${canonicalPath}`,
    ).href;

    document.title = title;

    setMeta("description", summary);

    setMeta(
      "robots",
      isPublicPage && !missingProduct && !emptyCollection && !filteredListing
        ? "index, follow"
        : "noindex, follow",
    );

    setMeta(
      "og:type",
      product ? "product" : "website",
      true,
    );

    setMeta("og:site_name", "GymDrobe", true);
    setMeta("og:title", title, true);
    setMeta("og:description", summary, true);
    if (missingProduct || emptyCollection) removeMeta("og:url", true);
    else setMeta("og:url", canonicalUrl, true);

    setMeta("twitter:title", title);
    setMeta("twitter:description", summary);

    updateCanonical(
      isPublicPage && !missingProduct && !emptyCollection
        ? canonicalUrl
        : null,
    );

    if (path === "/" && homepageSchema.current && !homepageSchema.current.isConnected) {
      document.head.appendChild(homepageSchema.current);
    } else if (path !== "/") {
      homepageSchema.current?.remove();
    }

    document.getElementById("gymdrobe-breadcrumb-schema")?.remove();
    const breadcrumbs = product
      ? productBreadcrumbs(origin, canonicalUrl, product)
      : collection && !filteredListing && !emptyCollection
        ? collectionBreadcrumbs(origin, path, collection)
        : null;
    if (breadcrumbs) {
      const script = document.createElement("script");
      script.id = "gymdrobe-breadcrumb-schema";
      script.type = "application/ld+json";
      script.textContent = JSON.stringify(breadcrumbs);
      document.head.appendChild(script);
    }

    document
      .getElementById("gymdrobe-product-schema")
      ?.remove();

    // Clear previous image metadata before applying this page's image.
    removeMeta("og:image", true);
    removeMeta("og:image:secure_url", true);
    removeMeta("og:image:type", true);
    removeMeta("og:image:width", true);
    removeMeta("og:image:height", true);
    removeMeta("og:image:alt", true);
    removeMeta("twitter:image");
    removeMeta("twitter:image:alt");

    const images = product
      ? getImages(product, origin)
      : [];

    const shareImage =
      images[0] ||
      new URL(DEFAULT_SHARE_IMAGE, origin).href;

    const imageAlt = images.length
      ? name
      : "GymDrobe wordmark";

    setMeta("og:image", shareImage, true);
    setMeta("og:image:alt", imageAlt, true);

    setMeta("twitter:image", shareImage);
    setMeta("twitter:image:alt", imageAlt);

    setMeta(
      "twitter:card",
      "summary_large_image",
    );

    // These dimensions describe the 1200x630 branded homepage preview.
    // Product photos can have different dimensions.
    if (!images.length) {
      setMeta(
        "og:image:secure_url",
        shareImage,
        true,
      );

      setMeta(
        "og:image:type",
        "image/png",
        true,
      );

      setMeta(
        "og:image:width",
        "1200",
        true,
      );

      setMeta(
        "og:image:height",
        "630",
        true,
      );
    }

    if (!product) {
      return;
    }

    const { schema } = productMetadata(product, origin);
    const ready = publicRoute?.direct ? publicRoute.ready && !publicRoute.error : catalogReady;
    const offer = ready && liveProductOffer(product, canonicalUrl);
    if (offer) schema.offers = offer;

    const policy = returnPolicyMarkup(
      product,
      canonicalUrl,
    );

    if (schema.offers && policy) {
      schema.offers.hasMerchantReturnPolicy =
        policy;
    }

    const script = document.createElement("script");

    script.id = "gymdrobe-product-schema";
    script.type = "application/ld+json";
    script.textContent = JSON.stringify(schema);

    document.head.appendChild(script);
  }, [
    pathname,
    search,
    products,
    publicRoute,
    loading,
    loaded,
    error,
  ]);

  return null;
}
