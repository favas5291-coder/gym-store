import { brandKey } from "../utils/brandIdentity.js";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Link,
  useLocation,
  useNavigationType,
  useSearchParams,
} from "react-router-dom";

import {
  useCatalog,
} from "../context/CatalogContext.jsx";

import {
  SHOP_DEPARTMENTS,
  catalogOptions,
  catalogProducts,
  filterProducts,
  matchesCategory,
  matchesSubcategory,
  normalizeCatalogText,
  productDepartment,
} from "../utils/catalog.js";

import { STOREFRONT_COLLECTIONS, collectionMatchesProduct } from "../utils/storefrontCollections.js";
import { discoveryConstraints, discoveryLabel, discoveryOffer, refinementChoices } from "../utils/discovery.js";
import ProductCard from "./ProductCard.jsx";
import { indexForCatalogue, searchCatalogue } from "../utils/smartSearch.js";
import { ProductImage } from "./StorefrontShared.jsx";
import Modal from "./Modal.jsx";
import { isNativeApp } from "../native/platform.js";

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

  const department = params.get("department");

  const selectedCategories = splitValues(
    params.get("category"),
  );

  const departmentProducts = products.filter(
    (product) =>
      !department ||
      productDepartment(product) === department,
  );

  const categoryOptions = catalogOptions(
    departmentProducts,
    "category",
    selectedCategories,
  );

  const scoped = departmentProducts.filter(
    (product) =>
      !selectedCategories.length ||
      selectedCategories.some((category) =>
        matchesCategory(product, category),
      ),
  );

  const selectedType =
    params.get("subcategory") || "";

  const subcategories = catalogOptions(
    scoped,
    "subcategory",
    selectedType ? [selectedType] : [],
  );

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

          {categoryOptions.map((category) => {
            const selected =
              selectedCategories.some((value) =>
                same(value, category),
              );

            const count =
              departmentProducts.filter((product) =>
                matchesCategory(product, category),
              ).length;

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

          {subcategories.map((value) => (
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

              <small>
                (
                {
                  scoped.filter((product) =>
                    matchesSubcategory(product, value),
                  ).length
                }
                )
              </small>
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
        ["brand", "BRAND", "brand"],
        ["gender", "FOR", "gender"],
        ["size", "SIZE", "sizes"],
        ["color", "COLOUR", "colors"],
      ].map(([key, label, field]) => {
        const selected = splitValues(
          params.get(key),
        );

        const options = catalogOptions(
          scoped,
          field,
          selected,
        );

        if (!options.length) return null;

        return (
          <details className="filter-group" key={key} open={Boolean(params.get(key))}><summary>{label}</summary><fieldset><legend className="sr-only">{label}</legend>

            {options.map((value) => {
              const count = key === "brand" && brandTotal != null ? brandTotal : scoped.filter(
                (product) =>
                  (
                    Array.isArray(product[field])
                      ? product[field]
                      : [product[field]]
                  ).some((item) =>
                    same(item, value),
                  ),
              ).length;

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

export default function ProductSection({ storefrontCollection }) {
  const {
    products: catalogue,
    loaded, publicRoute, ensureProducts, fullCatalogError,
    loading,
    error: loadError,
    refreshProducts,
  } = useCatalog();

  const { key: historyKey } = useLocation();
  const navigationType = useNavigationType();
  useLayoutEffect(() => {
    if (isNativeApp() || loadError) return;
    // Remember the offset on the results history entry before a product link
    // changes it. That entry survives a reload on the product detail page.
    const saved = window.history.state?.gymdrobeResultsY;
    if (!loading && navigationType === "POP" && Number.isFinite(saved)) {
      window.scrollTo({ top: saved, behavior: "instant" });
    }
    const remember = (event) => {
      if (!event.target.closest?.('a[href]')) return;
      const state = window.history.state;
      if (state?.gymdrobeResultsY !== window.scrollY) {
        window.history.replaceState({ ...state, gymdrobeResultsY: window.scrollY }, "");
      }
    };
    document.addEventListener("click", remember, true);
    return () => document.removeEventListener("click", remember, true);
  }, [historyKey, navigationType, loading, loadError]);

  const [shopPreview] = useState(readShopPreview);
  const [query, setParams] = useSearchParams();
  const showShopPreview = loading && !storefrontCollection && !query.size && shopPreview.length > 0;
  const params = useMemo(() => {
    if (!storefrontCollection) return query;
    const scoped = new URLSearchParams(query);
    scoped.delete("category");
    return scoped;
  }, [query, storefrontCollection]);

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
      product => !storefrontCollection || collectionMatchesProduct(storefrontCollection, product),
    ),
    [collectionSource, storefrontCollection],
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
    return searchCatalogue(indexForCatalogue(discoveryProducts), term, { strict: params.get("literal") === "1", constraints: discoveryActive ? discoveryConstraints(params) : undefined });
  }, [discoveryActive, discoveryProducts, params]);

  const result = useMemo(
    () => filterProducts(discoveryProducts, params, searchData),
    [discoveryProducts, params, searchData],
  );

  const matchedOffers = useMemo(() => new Map(searchData?.matches.map(match => [match.product, match])), [searchData]);

  const directPage = !discoveryActive && !loaded && publicRoute.cardPage && publicRoute.offset !== undefined;
  const total = !discoveryActive && !loaded && publicRoute.cardPage && (directPage || publicRoute.hasMore)
    ? Math.max(result.length, publicRoute.total) : result.length;
  const pages = Math.max(
    1,
    Math.ceil(total / PAGE_SIZE),
  );

  const page = Math.min(
    pages,
    Math.max(
      1,
      Number.parseInt(
        params.get("page") || "1",
        10,
      ) || 1,
    ),
  );

  const gridRef = useRef(null);
  const [nearbyPhotos, setNearbyPhotos] = useState(() => new Set());
  useEffect(() => {
    if (!gridRef.current || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting);
      if (!visible.length) return;
      for (const { target } of visible) observer.unobserve(target);
      setNearbyPhotos(previous => {
        const next = new Set(previous);
        for (const { target } of visible) next.add(target.dataset.productId);
        return next;
      });
    }, { rootMargin: "200px 0px" });
    for (const card of Array.from(gridRef.current.children).slice(2)) observer.observe(card);
    return () => observer.disconnect();
  }, [page, result, loading, loadError]);

  const startIndex = result.length
    ? (page - 1) * PAGE_SIZE + 1
    : 0;

  const endIndex = Math.min(
    page * PAGE_SIZE,
    directPage ? publicRoute.offset + result.length : result.length,
  );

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

    if (values.page) {
      document
        .getElementById("shop-results")
        ?.scrollIntoView({
          block: "start",
          behavior: "smooth",
        });
    }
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

    return `${storefrontCollection ? "" : "/shop"}?${next}`;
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
        {storefrontCollection ? <>
          <Link to="/shop">Shop</Link>
          <span>/</span>
          <span aria-current="page">{storefrontCollection.heading}</span>
        </> : <span>Shop</span>}
      </nav>

      <div className="shop-title">
        <div>
          <h1>{title}</h1>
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

      {!storefrontCollection && !query.size && !loading && !loadError && (
        <nav className="shop-category-links" aria-label="Shop by category">
          <Link to="/shop?availability=in-stock">Shop available products</Link>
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
          onClick={() => { ensureProducts(); setDrawer(true); }}
        >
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
          Sort by:{" "}

          <select
            value={
              params.get("sort") ||
              "recommended"
            }
            onChange={(event) =>
              change({
                sort: event.target.value,
              })
            }
          >
            <option value="recommended">
              Recommended
            </option>

            <option value="bestseller">
              Bestsellers
            </option>

            <option value="rating">
              Customer rating
            </option>

            <option value="discount">
              Best discount
            </option>

            <option value="price-low">
              Price: Low to high
            </option>

            <option value="price-high">
              Price: High to low
            </option>

            <option value="newest">
              New arrivals
            </option>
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
            <div className="empty-state">
              <h2>Loading products...</h2>

              <p>
                Getting the latest GymDrobe products.
              </p>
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

                <div className="product-grid" ref={gridRef}>
                  {(directPage ? result : result.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE))
                    .map((product, index) => (
                      <ProductCard
                        priority={index < 2}
                        loadPhoto={index < 2 || !window.IntersectionObserver || nearbyPhotos.has(String(product.id || product._id))}
                        key={historyKey + ":" + (product.id || product._id)}
                        product={product}
                        matchedOffer={matchedOffers.get(product) || product.discoveryOffer}
                        rememberSwatch
                      />
                    ))}
                </div>

                {!loading && pages > 1 && (
                  <nav
                    className="pagination"
                    aria-label="Product pages"
                  >
                    <button
                      type="button"
                      disabled={page === 1}
                      onClick={() =>
                        change({
                          page: String(page - 1),
                        })
                      }
                    >
                      Previous
                    </button>

                    <span>
                      Page{" "}
                      <strong>{page}</strong>{" "}
                      of{" "}
                      <strong>{pages}</strong>
                    </span>

                    <button
                      type="button"
                      disabled={page === pages}
                      onClick={() =>
                        change({
                          page: String(page + 1),
                        })
                      }
                    >
                      Next
                    </button>
                  </nav>
                )}
              </>
            )}

          {!loading &&
            !loadError &&
            result.length === 0 && (
              <div className="empty-state">
                <h2>
                  {products.length === 0
                    ? "No products are available yet"
                    : searchQuery
                      ? `No results for “${searchQuery}”`
                      : "No products match your filters"}
                </h2>

                <p>
                  {products.length === 0
                    ? "Products added to GymDrobe will appear here."
                    : "Try another category or remove some filters to explore the collection."}
                </p>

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
              Show {result.length}{" "}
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
