import { brandKey } from "../utils/brandIdentity.js";
import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  Link,
  useLocation,
  useSearchParams,
} from "react-router-dom";

import {
  useCatalog,
} from "../context/CatalogContext.jsx";

import {
  SHOP_DEPARTMENTS,
  catalogProducts,
  catalogueResults,
  shopSearchOptions,
  normalizeCatalogText,
} from "../utils/catalog.js";

import { STOREFRONT_COLLECTIONS, collectionMatchesProduct } from "../utils/storefrontCollections.js";
import { discoveryLabel, discoveryOffer, refinementChoices } from "../utils/discovery.js";
import { shopFacets } from "../utils/shopFacets.js";
import ProductFeed from "./ProductFeed.jsx";
import { indexForCatalogue, searchCatalogue } from "../utils/smartSearch.js";
import { ProductImage } from "./StorefrontShared.jsx";
import Modal from "./Modal.jsx";
import { listingPageLink } from "../utils/publicProductRoute.js";
import { distinctCards } from "../utils/productPages.js";

import { ArrowDownUp, SlidersHorizontal } from "lucide-react";
import "./ProductSection.css";

const sorting = {
  recommended: "Recommended",
  bestseller: "Bestsellers",
  rating: "Customer rating",
  discount: "Best discount",
  "price-low": "Price: Low to high",
  "price-high": "Price: High to low",
  newest: "New arrivals",
};
const PAGE_SIZE = 12;
const SHOP_PREVIEW_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

function readShopPreview() {
  try {
    const source = document.getElementById("gymdrobe-shop-preview");
    const preview = source && JSON.parse(source.textContent);
    const age = Date.now() - Date.parse(preview?.observedAt);
    if (age >= 0 && age < SHOP_PREVIEW_MAX_AGE && Array.isArray(preview.items)) return preview.items;
  } catch {
    // The existing loading state also works without a valid build snapshot.
  }
  return [];
}

const MULTI_VALUE_FILTERS = [
  "category",
  "size",
  "color",
  "brand",
  "gender",
];

const COLLECTIONS = {
  featured: "Trending",
  bestsellers: "Bestsellers",
  new: "New arrivals",
};

const splitValues = (value) =>
  String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const same = (a, b) =>
  normalizeCatalogText(a) === normalizeCatalogText(b);

function chipLabel(key, value) {
  if (["need", "workout", "refine"].includes(key)) return discoveryLabel(value) || value;
  if (key === "search") {
    return `Search: “${value}”`;
  }

  if (key === "department") {
    return (
      SHOP_DEPARTMENTS.find(
        (item) => item.id === value,
      )?.title || value
    );
  }

  if (key === "minPrice") {
    return `From ₹${value}`;
  }

  if (key === "maxPrice") {
    return `Up to ₹${value}`;
  }

  if (key === "size") {
    return `Size ${value}`;
  }

  if (key === "rating") {
    return `${value}★ & above`;
  }

  if (key === "discount") {
    return `${value}%+ off`;
  }

  if (key === "availability") {
    return value === "in-stock"
      ? "In stock"
      : "Out of stock";
  }

  if (key === "collection") {
    return Object.prototype.hasOwnProperty.call(
      COLLECTIONS,
      value,
    )
      ? COLLECTIONS[value]
      : value;
  }

  return value;
}

function Filters({
  params,
  change,
  reset,
  products,
  fixedCategory,
  fixedBrand,
  brandTotal,
}) {
  const minParam = params.get("minPrice") || "";
  const maxParam = params.get("maxPrice") || "";

  const [min, setMin] = useState(minParam);
  const [max, setMax] = useState(maxParam);
  const [error, setError] = useState("");

  useEffect(() => {
    setMin(minParam);
    setMax(maxParam);
  }, [minParam, maxParam]);

  const { categoryOptions, selectedCategories, subcategories, selectedType, filters } =
    useMemo(() => shopFacets(products, params), [products, params]);

  function toggle(key, value) {
    const current = splitValues(params.get(key));

    const selected = current.some((item) =>
      same(item, value),
    );

    change({
      [key]: (
        selected
          ? current.filter(
              (item) => !same(item, value),
            )
          : [...current, value]
      ).join(","),
    });
  }

  function applyPrice(event) {
    event.preventDefault();

    const low = min === "" ? null : Number(min);
    const high = max === "" ? null : Number(max);

    if (
      (low != null &&
        (!Number.isFinite(low) || low < 0)) ||
      (high != null &&
        (!Number.isFinite(high) || high < 0))
    ) {
      setError("Enter valid prices.");
      return;
    }

    if (
      low != null &&
      high != null &&
      low > high
    ) {
      setError("Minimum must be below maximum.");
      return;
    }

    setError("");

    change({
      minPrice: min,
      maxPrice: max,
    });
  }

  return (
    <div className="filter-content">
      <div className="filter-heading">
        <strong>FILTERS</strong>

        <button
          type="button"
          className="text-link"
          onClick={reset}
        >
          Clear all
        </button>
      </div>

      {!fixedCategory && categoryOptions.length > 0 && (
        <details className="filter-group" open><summary>CATEGORIES</summary><fieldset><legend className="sr-only">CATEGORIES</legend>

          {categoryOptions.map(({value: category, count}) => {
            const selected =
              selectedCategories.some((value) =>
                same(value, category),
              );

            return (
              <label
                className="check"
                key={category}
              >
                <input
                  type="checkbox"
                  checked={selected}
                  onChange={() => {
                    const next = selected
                      ? selectedCategories.filter(
                          (value) =>
                            !same(value, category),
                        )
                      : [
                          ...selectedCategories,
                          category,
                        ];

                    change({
                      category: next.join(","),
                      subcategory: "",
                      size: "",
                      color: "",
                    });
                  }}
                />

                <span>{category}</span>
                <small>({count})</small>
              </label>
            );
          })}
        </fieldset></details>
      )}

      {subcategories.length > 0 && (
        <details className="filter-group"><summary>PRODUCT TYPE</summary><fieldset><legend className="sr-only">PRODUCT TYPE</legend>

          {subcategories.map(({ value, count }) => (
            <label
              className="check"
              key={value}
            >
              <input
                type="radio"
                name="subcategory"
                checked={same(selectedType, value)}
                onChange={() =>
                  change({
                    subcategory: value,
                  })
                }
              />

              <span>{value}</span>

              <small>({count})</small>
            </label>
          ))}

          {selectedType && (
            <button
              type="button"
              className="text-link"
              onClick={() =>
                change({
                  subcategory: "",
                })
              }
            >
              Clear product type
            </button>
          )}
        </fieldset></details>
      )}

      <details className="filter-group" open><summary>PRICE</summary><fieldset><legend className="sr-only">PRICE</legend>

        <div className="filter-quick-options">
          {[
            ["Under ₹500", "", "499"],
            ["₹500–₹999", "500", "999"],
            ["₹1,000+", "1000", ""],
          ].map(([label, low, high]) => (
            <button
              type="button"
              className="text-link"
              key={label}
              onClick={() => {
                setMin(low);
                setMax(high);
                setError("");

                change({
                  minPrice: low,
                  maxPrice: high,
                });
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <form
          className="price-filter"
          onSubmit={applyPrice}
        >
          <div className="price-inputs">
            <label>
              Min ₹

              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                aria-label="Minimum price"
                value={min}
                onChange={(event) =>
                  setMin(event.target.value)
                }
              />
            </label>

            <label>
              Max ₹

              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                aria-label="Maximum price"
                value={max}
                onChange={(event) =>
                  setMax(event.target.value)
                }
              />
            </label>
          </div>

          {error && (
            <p
              className="field-error"
              role="alert"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            className="button secondary compact full"
          >
            Apply price
          </button>
        </form>
      </fieldset></details>

      {[
        ["brand", "BRAND"],
        ["gender", "FOR"],
        ["size", "SIZE"],
        ["color", "COLOUR"],
      ].map(([key, label]) => {
        if (fixedBrand && key === "brand") return null;
        const { selected, options } = filters[key];
        if (!options.length) return null;

        return (
          <details className="filter-group" key={key} open={Boolean(params.get(key))}><summary>{label}</summary><fieldset><legend className="sr-only">{label}</legend>

            {options.map(({ value, count: matches }) => {
              const count = key === "brand" && brandTotal != null ? brandTotal : matches;

              return (
                <label
                  className="check"
                  key={value}
                >
                  <input
                    type="checkbox"
                    checked={selected.some((item) =>
                      same(item, value),
                    )}
                    onChange={() =>
                      toggle(key, value)
                    }
                  />

                  <span>{value}</span>
                  <small>({count})</small>
                </label>
              );
            })}
          </fieldset></details>
        );
      })}

      <details className="filter-group" open><summary>AVAILABILITY</summary><fieldset><legend className="sr-only">AVAILABILITY</legend>

        <label className="check">
          <input
            type="checkbox"
            checked={
              params.get("availability") ===
              "in-stock"
            }
            onChange={() =>
              change({
                availability:
                  params.get("availability") ===
                  "in-stock"
                    ? ""
                    : "in-stock",
              })
            }
          />

          <span>In stock only</span>
        </label>
      </fieldset></details>

      <details className="filter-group"><summary>CUSTOMER RATING</summary><fieldset><legend className="sr-only">CUSTOMER RATING</legend>

        {[4, 3].map((rating) => (
          <label
            className="check"
            key={rating}
          >
            <input
              type="radio"
              name="rating"
              checked={
                params.get("rating") ===
                String(rating)
              }
              onChange={() =>
                change({
                  rating: String(rating),
                })
              }
            />

            <span>{rating} ★ & above</span>
          </label>
        ))}

        {params.get("rating") && (
          <button
            type="button"
            className="text-link"
            onClick={() =>
              change({
                rating: "",
              })
            }
          >
            Clear rating
          </button>
        )}
      </fieldset></details>

      <details className="filter-group"><summary>DISCOUNT</summary><fieldset><legend className="sr-only">DISCOUNT</legend>

        <label className="check">
          <input
            type="checkbox"
            checked={Boolean(
              params.get("discount"),
            )}
            onChange={() =>
              change({
                discount: params.get("discount")
                  ? ""
                  : "10",
              })
            }
          />

          <span>10% and above</span>
        </label>
      </fieldset></details>
    </div>
  );
}

export default function ProductSection({ storefrontCollection, storefrontBrand }) {
  const {
    products: catalogue,
    loaded, publicRoute, ensureProducts, fullCatalogError,
    loading,
    error: loadError,
    refreshProducts,
  } = useCatalog();

  const { key: historyKey, pathname } = useLocation();
  const [shown, setShown] = useState(PAGE_SIZE);
  const [shopPreview] = useState(readShopPreview);
  const [query, setParams] = useSearchParams();
  const showShopPreview = loading && !storefrontBrand && !storefrontCollection && !query.size && shopPreview.length > 0;
  const params = useMemo(() => {
    if (!storefrontCollection && !storefrontBrand) return query;
    const scoped = new URLSearchParams(query);
    if (storefrontCollection) scoped.delete("category");
    if (storefrontBrand) {
      scoped.delete("brand");
      scoped.delete("brandKey");
    }
    return scoped;
  }, [query, storefrontCollection, storefrontBrand]);

  // CSS hides this entire sidebar on phones. Avoid rendering its controls and
  // computing facet counts until the shopper can see one of the filter panels.
  const [desktopFilters, setDesktopFilters] = useState(
    () => !window.matchMedia("(max-width: 760px)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const sync = () => setDesktopFilters(!media.matches);
    media.addEventListener("change", sync);
    sync();
    return () => media.removeEventListener("change", sync);
  }, []);

  const [drawer, setDrawer] =
    useState(false);

  // The collection response supplies the final order and count. On a tap from
  // Home, recently received matching offers can already be opened.
  const selectedBrand = params.get("brandKey") || params.get("brand");
  // Legacy brand links may use a punctuation alias instead of the literal
  // registered spelling. Resolve these against the full index on a miss.
  useEffect(() => {
    if (selectedBrand && !loaded && publicRoute.cardPage && publicRoute.ready &&
        !loadError && !publicRoute.total && !fullCatalogError) ensureProducts();
  }, [selectedBrand, loaded, publicRoute.cardPage, publicRoute.ready, publicRoute.total,
    loadError, fullCatalogError, ensureProducts]);
  const plainBrandCollection = !storefrontCollection && Boolean(selectedBrand) && params.size === 2 &&
    params.get("availability") === "in-stock" && (params.has("brandKey") || !selectedBrand.includes(","));
  const previewCollection = loading && !catalogue.length && (plainBrandCollection ||
    (storefrontCollection && [...params.keys()].every(key => key === "refine")));
  const collectionSource = useMemo(() => {
    if (!previewCollection) return catalogue;
    return publicRoute.allKnown(true).filter(product =>
      (!plainBrandCollection || brandKey(product.brand) === brandKey(selectedBrand)) && discoveryOffer(product, params));
  }, [previewCollection, catalogue, publicRoute.allKnown, publicRoute.revision, params, plainBrandCollection, selectedBrand]);
  const products = useMemo(
    () => catalogProducts(collectionSource).filter(
      product => (!storefrontCollection || collectionMatchesProduct(storefrontCollection, product)) &&
        (!storefrontBrand || brandKey(product.catalogueBrand ?? product.brand) === brandKey(storefrontBrand)),
    ),
    [collectionSource, storefrontCollection, storefrontBrand],
  );

  const discoveryActive = ["need", "workout", "refine"].some(key => params.has(key));
  const discoveryProducts = useMemo(() => {
    if (!discoveryActive) return products;
    return products.flatMap(product => {
      const offer = discoveryOffer(product, params);
      return offer ? [{ ...product, selectedColor: offer.color, selectedSize: offer.size, discoveryOffer: offer }] : [];
    });
  }, [discoveryActive, products, params]);
  const displayRefinements = Boolean(storefrontCollection || params.get("category") || params.get("need") || params.get("workout"));
  const choices = useMemo(() => displayRefinements ? refinementChoices(products, params) : [], [displayRefinements, products, params]);
  const searchData = useMemo(() => {
    const term = params.get("search") || "";
    if (!term || ["bestseller", "bestsellers", "new", "new arrivals", "trending", "featured", "top rated"].includes(normalizeCatalogText(term))) return null;
    return searchCatalogue(indexForCatalogue(discoveryProducts), term, shopSearchOptions(params));
  }, [discoveryProducts, params]);

  const remote = !loaded && publicRoute.cardPage && publicRoute.paged && !previewCollection;
  const { products: result, matchedOffers } = useMemo(() => {
    // Card pages already have a stable rank + ID ordering. Re-sorting an
    // accumulating result would move products the shopper already passed.
    if (remote) return { products: discoveryProducts };
    const filtered = catalogueResults(discoveryProducts, params, searchData);
    return { ...filtered, products: distinctCards(filtered.products) };
  }, [discoveryProducts, params, searchData, remote]);

  const availableOnly = params.get("availability") === "in-stock";
  const sort = Object.hasOwn(sorting, params.get("sort")) ? params.get("sort") : "recommended";
  const singleSize = splitValues(params.get("size")).length === 1;
  const total = remote ? Math.max(result.length, publicRoute.total) : result.length;
  const requestedPage = Math.max(1, Number.parseInt(params.get("page"), 10) || 1);
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const offset = remote && publicRoute.offset !== undefined ? publicRoute.offset : (page - 1) * PAGE_SIZE;
  const rows = remote && publicRoute.offset !== undefined ? result : result.slice(offset);
  const startIndex = rows.length ? offset + 1 : 0;
  const endIndex = offset + (remote ? rows.length : Math.min(shown, rows.length));

  const searchQuery =
    params.get("search") || "";

  const department =
    params.get("department") || "";

  const categoryQuery =
    params.get("category") || "";

  const collection =
    params.get("collection") || "";

  const chips = [...params.entries()]
    .flatMap(([key, value]) =>
      MULTI_VALUE_FILTERS.includes(key)
        ? splitValues(value).map((item) => [
            key,
            item,
          ])
        : [[key, value]],
    )
    .filter(
      ([key, value]) =>
        value &&
        !["page", "sort", "literal"].includes(key),
    );

  const activeFilterCount = chips.filter(
    ([key]) =>
      ![
        "search",
        "collection",
        "department",
      ].includes(key),
  ).length;

  function change(values) {
    const next = new URLSearchParams(params);

    next.delete("page");

    for (const [key, value] of Object.entries(values)) {
      if (value !== "" && value != null) {
        next.set(key, String(value));
      } else {
        next.delete(key);
      }
    }

    setParams(next);
  }

  function reset() {
    const next = new URLSearchParams();

    if (searchQuery) {
      next.set("search", searchQuery);
    }

    if (department) {
      next.set("department", department);
    }

    setParams(next);
  }

  function removeChip(key, value) {
    if (MULTI_VALUE_FILTERS.includes(key)) {
      change({
        [key]: splitValues(params.get(key))
          .filter((item) => item !== value)
          .join(","),

        ...(key === "category"
          ? {
              subcategory: "",
              size: "",
              color: "",
            }
          : {}),
      });
    } else {
      change({
        [key]: "",
      });
    }
  }

  function collectionPath(value) {
    const next = new URLSearchParams();

    if (department) {
      next.set("department", department);
    }

    if (categoryQuery) {
      next.set("category", categoryQuery);
    }

    next.set("collection", value);

    return `${storefrontCollection || storefrontBrand ? "" : "/shop"}?${next}`;
  }

  let title =
    SHOP_DEPARTMENTS.find(
      (item) => item.id === department,
    )?.title || storefrontCollection?.heading || "All workout essentials";

  if (searchQuery) {
    title = `Results for “${searchQuery}”`;
  } else if (categoryQuery) {
    title = categoryQuery.replaceAll(
      ",",
      " & ",
    );
  } else if (
    collection &&
    Object.prototype.hasOwnProperty.call(
      COLLECTIONS,
      collection,
    )
  ) {
    title = department
      ? `${title} · ${COLLECTIONS[collection]}`
      : COLLECTIONS[collection];
  }

  const discoveryTitle = discoveryLabel(params.get("need") || params.get("workout"));
  if (discoveryTitle && !searchQuery) title = discoveryTitle;

  const filters = {
    params,
    change,
    reset,
    products,
    fixedCategory: Boolean(storefrontCollection),
    fixedBrand: Boolean(storefrontBrand),
    brandTotal: selectedBrand && !loaded && publicRoute.cardPage ? total : undefined,
  };

  const errorMessage =
    typeof loadError === "string"
      ? loadError
      : typeof loadError?.message === "string"
        ? loadError.message
        : "Please try loading the products again.";

  return (
    <div className="shop-page">
      <nav
        className="breadcrumb"
        aria-label="Breadcrumb"
      >
        <Link to="/">Home</Link>
        <span>/</span>
        {storefrontBrand ? <>
          <Link to="/brands">Brands</Link><span>/</span><span aria-current="page">{storefrontBrand}</span>
        </> : storefrontCollection ? <>
          <Link to="/shop">Shop</Link>
          <span>/</span>
          <span aria-current="page">{storefrontCollection.heading}</span>
        </> : <span>Shop</span>}
      </nav>

      <div className="shop-title">
        <div>
          {storefrontBrand ? <h2 className="gd-store-results">{title}</h2> : <h1>{title}</h1>}
          {storefrontCollection && !searchQuery && <p>{storefrontCollection.description}</p>}

          {!loadError && (
            <p
              className="muted"
              role="status"
            >
              {loading ? "\u00a0" : result.length === 0
                ? "No matching products"
                : total <= PAGE_SIZE
                  ? `${total} ${
                      total === 1
                        ? "product"
                        : "products"
                    }`
                  : `Showing ${startIndex}–${endIndex} of ${total} products`}
            </p>
          )}
        </div>

        <button
          type="button"
          className="buyable-filter"
          aria-pressed={availableOnly}
          aria-controls="shop-results"
          onClick={() => change({ availability: availableOnly ? "" : "in-stock" })}
        >
          <span aria-hidden="true">{availableOnly ? "✓" : ""}</span>
          Available to buy
        </button>

        {searchQuery && (
          <button
            type="button"
            className="text-link"
            onClick={() =>
              change({
                search: "",
              })
            }
          >
            Clear search
          </button>
        )}
      </div>

      {searchQuery && searchData?.correctedQuery && !loading && !loadError && (
        <div className="notice" role="status">
          Showing results for <strong>“{searchData.correctedQuery}”</strong>.{" "}
          <button type="button" className="text-link" onClick={() => change({ literal: "1" })}>
            Search instead for “{searchQuery}”
          </button>
        </div>
      )}

      {!storefrontBrand && !storefrontCollection && !query.size && !loading && !loadError && (
        <nav className="shop-category-links" aria-label="Shop by category">
          {Object.entries(STOREFRONT_COLLECTIONS)
            .filter(([, group]) => products.some(product => collectionMatchesProduct(group, product)))
            .map(([path, group]) => <Link key={path} to={path}>{group.heading}</Link>)}
        </nav>
      )}

      {displayRefinements && (choices.length > 0 || params.has("refine")) && <nav className="discovery-refinements" aria-label="Refine these products">
        {choices.map(rule => <button key={rule.id} type="button" aria-pressed={params.get("refine") === rule.id}
          onClick={() => change({ refine: params.get("refine") === rule.id ? "" : rule.id })}>{rule.label}</button>)}
        {params.has("refine") && <button type="button" onClick={() => change({ refine: "" })}>Clear refinement</button>}
      </nav>}
      <div className="shop-toolbar">
        <button
          type="button"
          className="button secondary mobile-filter"
          aria-haspopup="dialog"
          onClick={() => { ensureProducts(); setDrawer(true); }}
        >
          <SlidersHorizontal size={17} aria-hidden="true" />
          Filters
          {activeFilterCount > 0
            ? ` (${activeFilterCount})`
            : ""}
        </button>

        <div
          className="collection-links"
          aria-label="Popular collections"
        >
          {Object.entries(COLLECTIONS).map(
            ([value, label]) => (
              <Link
                key={value}
                to={collectionPath(value)}
                aria-current={
                  collection === value
                    ? "page"
                    : undefined
                }
              >
                {label}
              </Link>
            ),
          )}
        </div>

        <label className="sort-label">
          <ArrowDownUp size={17} aria-hidden="true" />
          <span>Sort by:</span>
          <span className="gd-sort-selection" aria-hidden="true">{sorting[sort]}</span>
          <select aria-label="Sort by:" value={sort} onChange={event => change({ sort: event.target.value })}>
            {Object.entries(sorting).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>

      {publicRoute.cardPage && fullCatalogError && <p role="status">
        Some filter options couldn’t be loaded. <button type="button" className="text-link" onClick={() => refreshProducts()}>Retry filters</button>
      </p>}
      <div className="shop-layout">
        <aside
          className="desktop-filters"
          onFocusCapture={ensureProducts} onPointerDownCapture={ensureProducts}
          aria-label="Product filters"
        >
          {desktopFilters && (!loading || products.length > 0) && <Filters {...filters} />}
        </aside>

        <div
          className="shop-results"
          id="shop-results"
          aria-busy={loading}
        >
          {chips.length > 0 && (
            <div className="active-filter-area">
              <div className="filter-chips">
                {chips.map(([key, value]) => (
                  <button
                    type="button"
                    key={`${key}-${value}`}
                    onClick={() =>
                      removeChip(key, value)
                    }
                    aria-label={`Remove ${key} filter: ${chipLabel(
                      key,
                      value,
                    )}`}
                  >
                    {chipLabel(key, value)}

                    <span aria-hidden="true">
                      ×
                    </span>
                  </button>
                ))}
              </div>

              {activeFilterCount > 1 && (
                <button
                  type="button"
                  className="text-link"
                  onClick={reset}
                >
                  Clear filters
                </button>
              )}
            </div>
          )}

          {showShopPreview && (
            <>
              <p className="muted" role="status">Previewing products while current prices and availability load.</p>
              <div className="product-grid" data-shop-preview>
                {shopPreview.map(item => (
                  <article className="gm-product-card" key={item.path}>
                    <div className="gm-product-visual">
                      <Link className="gm-product-image" to={item.path} aria-label={`View ${item.name}`}>
                        <ProductImage product={item} decorative />
                      </Link>
                    </div>
                    <div className="gm-product-copy">
                      <Link className="gm-product-info-link" to={item.path}><h3>{item.name}</h3></Link>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}

          {loading && !showShopPreview && !(previewCollection && result.length) && (
            <div role="status">
              <span className="sr-only">Loading products...</span>
              <div className="product-grid gd-shelf-loading" aria-hidden="true">
                {Array.from({length: 8}, (_, i) => <div key={i} />)}
              </div>
            </div>
          )}

          {!loading && loadError && (
            <div
              className="empty-state"
              role="alert"
            >
              <h2>Unable to load products</h2>

              <p>{errorMessage}</p>

              <button
                type="button"
                className="button"
                onClick={publicRoute.active ? publicRoute.refresh : refreshProducts}
              >
                Try again
              </button>
            </div>
          )}

          {(!loading || previewCollection) &&
            !loadError &&
            result.length > 0 && (
              <>
                <h2 className="sr-only">Product results</h2>
                <div className="shop-results-head">
                  <Link to="/compare?guide=1" className="shop-choose-link">Help me choose</Link>
                  <span className="muted">
                    {loading ? "\u00a0" : `${startIndex}–${endIndex} of ${total}`}
                  </span>
                </div>

                <ProductFeed key={historyKey} rows={rows}
                  remote={remote ? publicRoute : null} ready={!loading}
                  singleSize={singleSize} offers={matchedOffers} onCount={setShown}
                  previousLink={offset ? listingPageLink(pathname, params, Math.ceil(offset / PAGE_SIZE)) : null}
                  nextLink={listingPageLink(pathname, params, Math.ceil(endIndex / PAGE_SIZE) + 1)} />
              </>
            )}

          {!loading &&
            !loadError &&
            result.length === 0 && (
              <div className="empty-state">
                <h2>
                  {availableOnly
                    ? "No matching products are available to buy right now"
                    : products.length === 0
                    ? "No products are available yet"
                    : searchQuery
                      ? `No results for “${searchQuery}”`
                      : "No products match your filters"}
                </h2>

                <p>
                  {availableOnly
                    ? "Try other filters or check back later."
                    : products.length === 0
                    ? "Products added to GymDrobe will appear here."
                    : "Try another category or remove some filters to explore the collection."}
                </p>

                {availableOnly && (storefrontCollection || chips.length > 1) && (
                  <Link className="button" to="/shop?availability=in-stock">See all available products</Link>
                )}

                {searchData?.broaderQuery && (
                  <button type="button" className="button secondary"
                    onClick={() => change({ search: searchData.broaderQuery, literal: "" })}>
                    Search “{searchData.broaderQuery}” at any price
                  </button>
                )}

                {searchQuery && !searchData?.broaderQuery && searchData?.related?.length > 0 && (
                  <div className="smart-search-recovery">
                    <p>Explore a related category:</p>
                    <div className="empty-actions">
                      {searchData.related.map((category) => (
                        <Link key={category} className="button secondary"
                          to={`/shop?${new URLSearchParams({category})}`}>
                          {category}
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                {products.length > 0 && (
                  <div className="empty-actions">
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        className="button"
                        onClick={reset}
                      >
                        Clear filters
                      </button>
                    )}

                    <button
                      type="button"
                      className="button secondary"
                      onClick={() =>
                        setParams({})
                      }
                    >
                      Browse all products
                    </button>
                  </div>
                )}
              </div>
            )}
        </div>
      </div>

      {drawer && (
        <Modal
          title={
            activeFilterCount > 0
              ? `Filters (${activeFilterCount})`
              : "Filter products"
          }
          className="filter-modal"
          onClose={() => setDrawer(false)}
        >
          <Filters {...filters} />

          <div className="mobile-filter-actions">
            {activeFilterCount > 0 && (
              <button
                type="button"
                className="button secondary full"
                onClick={reset}
              >
                Clear filters
              </button>
            )}

            <button
              type="button"
              className="button full"
              onClick={() => setDrawer(false)}
            >
              Show {total}{" "}
              {total === 1
                ? "product"
                : "products"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
