import { useMemo, useState } from "react";
import { productPhotoAttributes, productGridSizes } from "../utils/responsiveProductImage.js";
import { blendPhotoFrame } from "../utils/productPhotoFrame.js";

import {
  productImageSources,
} from "../utils/productImages.js";

import {
  isPublicImageUrl,
} from "../utils/imageUrl.js";

import {
  getDiscountPercentage,
  getDiscountedPrice,
  getOriginalPrice,
  money,
} from "../utils/productPricing.js";

import {
  getTotalStock,
} from "../utils/cartUtils.js";

import { collectionPathForCategory } from "../utils/storefrontCollections.js";

export { money };

// Include local image URLs in production.
// Images download only when the browser requests them.
const bundledImages = import.meta.glob(
  "/src/assets/**/*.{jpg,jpeg,png,webp,avif,gif,svg,JPG,JPEG,PNG,WEBP,AVIF,GIF,SVG}",
  {
    eager: true,
    query: "?url",
    import: "default",
  },
);

export function productPath(id, selection) {
  const path = `/product/${encodeURIComponent(id)}`;
  if (!selection) return path;
  const query = new URLSearchParams();
  if (selection.selectedColor) query.set("colour", selection.selectedColor);
  if (selection.selectedSize) query.set("size", selection.selectedSize);
  if (selection.galleryPosition > 1) query.set("photo", selection.galleryPosition);
  return query.size ? path + "?" + query : path;
}

export const categoryPath = (name) =>
  collectionPathForCategory(name) || `/shop?${new URLSearchParams({
    category: name,
  })}`;

export function priceDetails(product) {
  return {
    valid:
      product?.price != null &&
      Number.isFinite(Number(product.price)) &&
      Number(product.price) >= 0,

    price: getOriginalPrice(product),
    discount: getDiscountPercentage(product),
    selling: getDiscountedPrice(product),
  };
}

export const inStock = (product) =>
  getTotalStock(product) > 0;

export const validProducts = (list) =>
  (Array.isArray(list) ? list : []).filter(
    (product) =>
      product &&
      product.id != null &&
      product.name,
  );

// Resolve local assets, public paths and hosted images.
export function resolveProductImage(value) {
  if (typeof value !== "string") {
    return "";
  }

  const source = value.trim();

  if (!source) {
    return "";
  }

  if (/^https?:\/\//i.test(source)) {
    return isPublicImageUrl(source)
      ? source
      : "";
  }

  // Preserve image data and browser-generated previews.
  if (
    /^data:image\//i.test(source) ||
    /^blob:/i.test(source)
  ) {
    return source;
  }

  // Reject other URL schemes and Windows file paths.
  if (/^[a-z][a-z0-9+.-]*:/i.test(source)) {
    return "";
  }

  let pathname = source
    .split(/[?#]/)[0]
    .replace(/\\/g, "/");

  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    // Keep the original path if decoding is invalid.
  }

  pathname = pathname.replace(/^\.\//, "");

  if (pathname.startsWith("src/assets/")) {
    pathname = `/${pathname}`;
  } else if (
    pathname.startsWith("../assets/")
  ) {
    pathname =
      "/src/assets/" +
      pathname.slice("../assets/".length);
  }

  if (pathname.startsWith("/src/assets/")) {
    return bundledImages[pathname] || "";
  }

  // Public files are served without the public prefix.
  if (pathname.startsWith("/public/")) {
    return pathname.slice("/public".length);
  }

  if (pathname.startsWith("public/")) {
    return (
      "/" +
      pathname.slice("public/".length)
    );
  }

  // Preserve query strings on public and built image URLs.
  return source.startsWith("/")
    ? source
    : `/${source.replace(/^\.\/+/, "")}`;
}

function imageCandidates(product) {
  const sources = productImageSources(product);
  const selected = sources.indexOf(product?.selectedPhoto);
  if (selected > 0) sources.unshift(...sources.splice(selected, 1));

  return [
    ...new Set(
      sources
        .map(resolveProductImage)
        .filter(Boolean),
    ),
  ];
}

function ProductImageContent({
  product,
  sources,
  className,
  eager,
  decorative,
  fetchPriority,
  decoding,
  sizes,
  onLoad,
}) {
  const [index, setIndex] = useState(0);

  const [
    failedResponsive,
    setFailedResponsive,
  ] = useState("");

  const source = sources[index];

  const responsive = useMemo(() => productPhotoAttributes(source, sizes), [source, sizes]);
  const [failedPreview, setFailedPreview] = useState("");
  const attributes = failedResponsive === source
    ? { src: failedPreview === source ? source : responsive.src }
    : responsive;

  if (source) {
    return (
      <img
        key={source}
        {...attributes}
        style={{ objectFit: "contain", objectPosition: "center", backgroundColor: "#fff", padding: 0 }}
        className={className}
        alt={
          decorative
            ? ""
            : product?.name || "Product"
        }
        loading={eager ? "eager" : "lazy"}
        decoding={decoding}
        width={480}
        height={600}
        fetchPriority={fetchPriority}
        onLoad={event => {
          blendPhotoFrame(event.currentTarget, source);
          onLoad?.(event);
        }}
        onError={() => {
          if (attributes.srcSet) {
            // A remote detail size can fail while the same-origin card photo is still available.
            setFailedResponsive(source);
          } else if (attributes.src !== source && failedPreview !== source) {
            setFailedPreview(source);
          } else {
            setIndex(
              (current) => current + 1,
            );
          }
        }}
      />
    );
  }

  return (
    <span
      className={`gm-image-fallback ${className}`}
      aria-hidden={decorative || undefined}
    >
      <span className="image-placeholder-mark" aria-hidden="true">GD</span>

      <span className="sr-only">
        {product?.name || "GymDrobe"}
      </span>

      <small>
        Photo unavailable
      </small>
    </span>
  );
}

export function ProductImage({
  product,
  className = "",
  eager = false,
  decorative = false,
  fetchPriority = "auto",
  decoding = "async",
  onLoad,

  sizes = productGridSizes,
}) {
  const sources = imageCandidates(product);

  return (
    <ProductImageContent
      key={JSON.stringify(sources)}
      product={product}
      sources={sources}
      className={className}
      eager={eager}
      decorative={decorative}
      fetchPriority={fetchPriority}
      decoding={decoding}
      sizes={sizes}
      onLoad={onLoad}
    />
  );
}

export function Arrow({
  direction = "right",
}) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
      style={
        direction === "left"
          ? {
              transform: "rotate(180deg)",
            }
          : undefined
      }
    >
      <path d="M4 12h16m-6-6 6 6-6 6" />
    </svg>
  );
}

export function Heart({
  filled = false,
}) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />
    </svg>
  );
}
