// Colour galleries are shared by every size.
// These helpers do not make network requests.

function isProductImageSource(value) {
  if (typeof value !== "string") {
    return false;
  }

  const source = value.trim();

  if (
    !source ||
    source.length > 2000 ||
    /[\u0000-\u001f\u007f<>\\]/.test(source)
  ) {
    return false;
  }

  if (/^https?:\/\//i.test(source)) {
    try {
      const url = new URL(source);
      const host = url.hostname.toLowerCase();

      return (
        !url.username &&
        !url.password &&
        ![
          "localhost",
          "::1",
          "[::1]",
        ].includes(host) &&
        !host.endsWith(".localhost") &&
        !/^127\./.test(host)
      );
    } catch {
      return false;
    }
  }

  return (
    !/^[a-z][a-z0-9+.-]*:/i.test(source) &&
    !source.startsWith("//") &&
    !source.startsWith("#") &&
    !source.startsWith("?")
  );
}

function normalizeColorImages(
  value,
  colors = null,
) {
  if (value == null) {
    return [];
  }

  if (
    !Array.isArray(value) ||
    value.length > 50
  ) {
    throw new Error(
      "Use up to 50 colour photo groups.",
    );
  }

  const result = [];
  const seen = new Set();

  let total = 0;

  for (const row of value) {
    if (
      !row ||
      typeof row !== "object" ||
      Array.isArray(row) ||
      typeof row.color !== "string" ||
      !row.color.trim() ||
      row.color.trim().length > 80 ||
      /[\u0000-\u001f\u007f]/.test(row.color) ||
      !Array.isArray(row.images) ||
      row.images.length > 20
    ) {
      throw new Error(
        "Each colour needs a name and up to 20 photo links.",
      );
    }

    const color = row.color.trim();

    if (seen.has(color.toLowerCase())) {
      throw new Error(
        `Photo group ${color} is repeated.`,
      );
    }

    seen.add(color.toLowerCase());

    if (
      colors &&
      !colors.includes(color)
    ) {
      throw new Error(
        `Photo colour ${color} must match an available colour exactly.`,
      );
    }

    if (
      row.images.some(
        (image) =>
          !isProductImageSource(image),
      )
    ) {
      throw new Error(
        `${color}: use hosted HTTP/HTTPS images or website image paths. Local files, localhost and unsafe URLs are not supported.`,
      );
    }

    const images = [
      ...new Set(
        row.images.map(
          (image) => image.trim(),
        ),
      ),
    ];

    total += images.length;

    if (total > 100) {
      throw new Error(
        "Use no more than 100 colour photos across this product.",
      );
    }

    if (images.length) {
      result.push({
        color,
        images,
      });
    }
  }

  return result;
}

function colorPhotoSources(product, color) {
  if (!color || !Array.isArray(product?.colorImages)) return [];
  const assigned = product.colorImages.find(row => row?.color === color);
  return Array.isArray(assigned?.images) ? assigned.images.filter(isProductImageSource) : [];
}

function usesDefaultPhoto(product, color) {
  return !!color && product?.colors?.length > 1 && !colorPhotoSources(product, color).length &&
    productImageSources(product, color).length > 0;
}

function productImageSources(
  product,
  selectedColor = product?.selectedColor,
) {
  const photos = colorPhotoSources(product, selectedColor);
  // A generic gallery can include every colour. Do not substitute a photo
  // explicitly assigned to a different option for a missing colour.
  const otherColors = selectedColor && !photos.length && Array.isArray(product?.colorImages)
    ? new Set(product.colorImages.flatMap(row => Array.isArray(row?.images) ? row.images : []))
    : null;

  const sources = photos.length
    ? photos
    : [
        product?.image,

        ...(Array.isArray(product?.images)
          ? product.images
          : []),
      ].filter(source => !otherColors?.has(source));

  // Preserve existing browser-generated default previews.
  // Saved colour galleries require hosted URLs or website paths.
  const validSources = sources.filter(
    (value) =>
      isProductImageSource(value) ||
      (
        !photos.length &&
        typeof value === "string" &&
        /^(?:data:image\/|blob:)/i.test(
          value.trim(),
        )
      ),
  );

  return [
    ...new Set(
      validSources.map(
        (value) => value.trim(),
      ),
    ),
  ];
}

function selectedProductImage(
  product,
  color,
) {
  return (
    productImageSources(product, color)[0] ||
    ""
  );
}

export {
  colorPhotoSources,
  isProductImageSource,
  normalizeColorImages,
  productImageSources,
  selectedProductImage,
  usesDefaultPhoto,
};
