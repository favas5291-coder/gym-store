import test from "node:test";
import assert from "node:assert/strict";
import { catalogOptions, matchesCategory, matchesSubcategory, normalizeCatalogText, productDepartment } from "../src/utils/catalog.js";
import { shopFacets } from "../src/utils/shopFacets.js";

function fixture(i) {
  const category = ["T-shirts", "Compression T-shirt", "Sneakers", "Bottles", "Accessories", "Protein"][i % 6];
  return {
    category, subcategory: i % 3 === 0 ? "Shirts" : category, brand: "Label " + (i % 50),
    sizes: ["S", "L", " l "], colors: [i % 2 ? "Black" : "Grey", "grey"],
    gender: i % 2 ? "Men" : "Women",
  };
}

test("shop counts match the catalogue rules, including aliases and selected options without matches", () => {
  const products = Array.from({length: 150}, (_, i) => fixture(i));
  for (const query of ["", "department=workout&category=Tee&size=XXL,L&brand=Missing",
    "category=Water+Bottles&color=Green", "category=Accessories,Shoes&subcategory=Sneakers"]) {
    const params = new URLSearchParams(query);
    const current = shopFacets(products, params);
    const scope = products.filter(row => !params.get("department") || productDepartment(row) === params.get("department"));
    const selected = (params.get("category") || "").split(",").filter(Boolean);
    const filtered = scope.filter(row => !selected.length || selected.some(label => matchesCategory(row, label)));
    const counts = (rows, field, values, match) => catalogOptions(rows, field, values)
      .map(value => ({value, count: rows.filter(row => match(row, value)).length}));
    assert.deepEqual(current.categoryOptions, counts(scope, "category", selected, matchesCategory));
    assert.deepEqual(current.subcategories, counts(filtered, "subcategory", [params.get("subcategory")], matchesSubcategory));
    for (const [key, field] of Object.entries({brand:"brand",gender:"gender",size:"sizes",color:"colors"})) {
      const options = counts(filtered, field, (params.get(key) || "").split(","), (row, value) =>
        [row[field]].flat().some(other => normalizeCatalogText(other) === normalizeCatalogText(value)));
      assert.deepEqual(current.filters[key].options, options);
    }
  }
});

test("large controlled catalogues are scanned once per facet set", () => {
  for (const size of [1000, 10000, 100000]) {
    let reads = 0;
    const items = Array.from({length: size}, (_, i) => fixture(i));
    const tracked = new Proxy(items, {get(target, key) {
      if (key !== "length") reads++;
      return target[key];
    }});
    const result = shopFacets(tracked, new URLSearchParams());
    assert.equal(reads, size);
    assert.equal(result.filters.brand.options.length, 50);
    assert.equal(result.filters.brand.options.reduce((total, option) => total + option.count, 0), size);
    assert.equal(result.filters.color.options.find(item => item.value.toLowerCase() === "grey").count, size);
  }
});
