// Run with node scripts/benchmark-shop-facets.mjs. Controlled algorithm
// timings only. No requests, customer data, rendering or production access.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { catalogOptions, normalizeCatalogText } from "../src/utils/catalog.js";
import { shopFacets } from "../src/utils/shopFacets.js";

function previous(products) {
  // The old inner options loop alone. Category counts excluded from baseline.
  return ["brand", "gender", "sizes", "colors"].map(field => catalogOptions(products, field).map(value => ({
    value,
    count: products.filter(product => (Array.isArray(product[field]) ? product[field] : [product[field]])
      .some(item => normalizeCatalogText(item) === normalizeCatalogText(value))).length,
  })));
}

for (const size of [1000, 10000, 100000]) {
  const products = Array.from({length: size}, (_, i) => {
    const category = ["T-shirts", "Compression T-shirt", "Sneakers", "Bottles", "Accessories", "Protein"][i % 6];
    return { category, subcategory: i % 3 === 0 ? "Shirts" : category, brand: "Label " + (i % 50),
      sizes: ["S", "L", " l "], colors: [i % 2 ? "Black" : "Grey", "grey"],
      gender: i % 2 ? "Men" : "Women" };
  });
  for (let run = 1; run <= (size === 100000 ? 1 : 3); run++) {
    const start = performance.now();
    const before = previous(products);
    const split = performance.now();
    const { filters } = shopFacets(products, new URLSearchParams());
    const end = performance.now();
    assert.deepEqual(["brand", "gender", "size", "color"].map(key => filters[key].options), before);
    console.log(JSON.stringify({ kind: "synthetic shop filters", size, run,
      previousMs: Math.round(split - start), updatedMs: Math.round(end - split) }));
  }
}
