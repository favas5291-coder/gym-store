import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { productPhotoAttributes, productZoomSource, homeCategorySizes } from "../src/utils/responsiveProductImage.js";

const shirt = "https://coitonic.com/cdn/shop/files/69_801024fe-72f0-492f-9565-7f2f03f7f186.jpg?v=1774514150&width=900";
const black = "https://coitonic.com/cdn/shop/files/70_76158701-9e0b-42fa-8752-1c8ba720b9b3.jpg?v=1774514502&width=900";

test("category and swatch previews preserve the distinct original angles", () => {
  const category = productPhotoAttributes(shirt, homeCategorySizes);
  assert.equal(category.sizes, homeCategorySizes);
  assert.match(category.src, /shirt-men-360\.webp$/);
  assert.match(productPhotoAttributes(black).src, /shirt-men-black-swatch-360\.webp$/);
  for (const url of [category.src, productPhotoAttributes(black).src]) {
    assert.ok(existsSync(new URL("../public" + url, import.meta.url)));
  }
});

test("supplement thumbnails have intermediate resolutions without requesting the provider original", () => {
  const clean = "https://img6.hkrtcdn.com/45127/prd_4512655-MuscleBlaze-Biozyme-Whey-PR-2.2-lb-Chocolate-Fudge_o.jpg";
  const result = productPhotoAttributes(clean + clean, "66px");
  assert.match(result.srcSet, /hk-4512655-320\.webp 320w/);
  assert.match(result.srcSet, /hk-4512655-720\.webp 720w/);
  assert.doesNotMatch(result.srcSet, /hkrtcdn/);
  assert.equal(productZoomSource(clean + clean), clean);
  assert.equal(productZoomSource(clean + "https://example.org/test.jpg"), clean + "https://example.org/test.jpg");
});

test("public resize instructions preserve the whole photo and only opt-in zoom asks for more pixels", () => {
  const sample = "https://cdn.shopify.com/s/files/1/1/files/photo.jpg?v=17&width=960&height=1280&crop=center";
  const result = productPhotoAttributes(sample);
  assert.doesNotMatch(result.srcSet, /crop=|height=|2000w/);
  assert.match(productZoomSource(sample), /v=17&width=2000$/);
  const signed = sample + "&signature=abc";
  assert.equal(productPhotoAttributes(signed).src, signed);
  assert.equal(productPhotoAttributes(signed).srcSet, undefined);
  assert.equal(productZoomSource(signed), signed);
});
