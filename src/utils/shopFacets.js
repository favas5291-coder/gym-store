import {
  catalogOptions, matchesCategory, matchesSubcategory,
  normalizeCatalogText, productDepartment,
} from "./catalog.js";

const fields = { brand: "brand", gender: "gender", size: "sizes", color: "colors" };
const selectedValues = value => (value || "").split(",").map(item => item.trim()).filter(Boolean);

// The category alias predicates use only category and subcategory. Reuse their
// answer for products in the same group. Count each brand, colour or size at
// most once per product, even if the feed contains duplicate spelling variants.
export function shopFacets(products, params) {
  const department = params.get("department");
  const selectedCategories = selectedValues(params.get("category"));
  const selectedType = params.get("subcategory") || "";
  const counts = new Map();
  const groups = [];
  const byCategory = new Map();
  const normalized = new Map();
  function add(options, raw, row) {
    if (typeof raw !== "string" && typeof raw !== "number") return;
    let key = normalized.get(raw);
    if (key === undefined) {
      key = normalizeCatalogText(raw);
      normalized.set(raw, key);
    }
    if (!key) return;
    let option = options.get(key);
    if (!option) {
      option = { value: String(raw).trim(), count: 0, last: -1 };
      options.set(key, option);
    }
    if (row !== undefined && row !== option.last) {
      option.last = row;
      option.count++;
    }
  }

  const facets = Object.entries(fields);
  for (const [key] of facets) counts.set(key, new Map());
  for (let row = 0; row < products.length; row++) {
    const product = products[row];
    if (!product || product.isActive === false) continue;
    let types = byCategory.get(product.category);
    if (!types) {
      types = new Map();
      byCategory.set(product.category, types);
    }
    if (!types.has(product.subcategory)) {
      const group = {
        product, count: 0,
        inScope: !selectedCategories.length || selectedCategories.some(label => matchesCategory(product, label)),
      };
      if (department && productDepartment(product) !== department) types.set(product.subcategory, null);
      else {
        groups.push(group);
        types.set(product.subcategory, group);
      }
    }
    const group = types.get(product.subcategory);
    if (!group) continue;
    group.count++;
    if (!group.inScope) continue;
    for (const [key, field] of facets) {
      const values = product[field];
      const options = counts.get(key);
      if (Array.isArray(values)) {
        for (const value of values) add(options, value, row);
      } else add(options, values, row);
    }
  }

  function groupCounts(rows, field, selected, match) {
    const labels = catalogOptions(rows.map(group => group.product), field, selected);
    return labels.map(value => ({
      value,
      count: rows.reduce((sum, group) => sum + (match(group.product, value) ? group.count : 0), 0),
    }));
  }
  const filters = {};
  for (const [key, options] of counts) {
    const selected = selectedValues(params.get(key));
    for (const value of selected) add(options, value);
    filters[key] = {
      selected,
      options: [...options.values()].map(({ value, count }) => ({ value, count }))
        .sort((a, b) => a.value.localeCompare(b.value)),
    };
  }
  return {
    selectedCategories, selectedType, filters,
    categoryOptions: groupCounts(groups, "category", selectedCategories, matchesCategory),
    subcategories: groupCounts(groups.filter(group => group.inScope), "subcategory",
      selectedType ? [selectedType] : [], matchesSubcategory),
  };
}
