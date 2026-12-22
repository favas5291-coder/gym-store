import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useLocation } from "react-router-dom";

import { useAuth } from "./AuthContext.jsx";

import {
  getTotalStock,
} from "../utils/cartUtils.js";

import {
  createProduct,
  getProducts,
  startupProductData,
  clearPublicProductReads,
  updateProduct,
} from "../services/productApi.js";

import { publicProductRoute } from "../utils/publicProductRoute.js";
import { STOREFRONT_COLLECTIONS } from "../utils/storefrontCollections.js";
import { usePublicProductRoute } from "../hooks/usePublicProductRoute.js";

const CatalogContext = createContext(null);

const CATALOG_REFRESH_MS = 60000;
const FOCUS_REFRESH_MS = 15000;

function availabilityRoute(path) {
  return /^\/(?:checkout|order-success|orders|admin)(?:\/|$)/.test(
    path,
  );
}

function numeric(value, fallback = 0) {
  const parsed = Number(value);

  return Number.isFinite(parsed)
    ? parsed
    : fallback;
}

function objectValue(value) {
  return (
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  )
    ? value
    : {};
}

function normalizeProduct(product) {
  if (
    !product ||
    typeof product !== "object"
  ) {
    return null;
  }

  const id = product.id || product._id;

  if (!id) {
    return null;
  }

  return {
    ...product,

    id: String(id),
    _id: String(product._id || id),

    name: product.name || "",
    slug: product.slug || "",

    category: product.category || "",
    subcategory: product.subcategory || "",

    brand: product.brand || "GymDrobe",
    catalogueBrand: typeof product.brand === "string" ? product.brand.trim() : "",
    // Catalogue review: the public tumbler title and COITONIC brand disagree.
    brandNeedsReview: String(id) === "6ad26d85d8f991271e3d1fd3" &&
      /^cult\b/i.test(product.name || "") && /^coitonic$/i.test(product.brand || ""),
    gender: product.gender || "Unisex",

    price: product.catalogueOnly ? null : numeric(product.price),
    discount: numeric(product.discount),
    stock: numeric(product.stock),

    rating: numeric(product.rating),
    reviewCount: numeric(product.reviewCount),

    sizes: Array.isArray(product.sizes)
      ? product.sizes.map(String)
      : [],

    colors: Array.isArray(product.colors)
      ? product.colors.map(String)
      : [],

    images: Array.isArray(product.images)
      ? product.images
      : [],

    tags: Array.isArray(product.tags)
      ? product.tags
      : [],

    highlights: Array.isArray(product.highlights)
      ? product.highlights
      : [],

    careInstructions: Array.isArray(
      product.careInstructions,
    )
      ? product.careInstructions
      : [],

    reviews: Array.isArray(product.reviews)
      ? product.reviews
      : [],

    variants: objectValue(product.variants),

    specifications: objectValue(
      product.specifications,
    ),

    delivery: objectValue(product.delivery),

    isFeatured: Boolean(product.isFeatured),
    isBestSeller: Boolean(product.isBestSeller),

    isNew: Boolean(
      product.isNew ?? product.isNewArrival,
    ),

    isActive: product.isActive !== false,
  };
}

function activeProducts(rows) {
  return rows.map(normalizeProduct).filter(product => product?.isActive);
}

const awaitingIndex = [];

function prepareForApi(product) {
  const {
    id,
    _id,
    createdAt,
    updatedAt,
    __v,
    isNew,
    stockStatus,
    totalStock,
    rating,
    reviewCount,
    ...productData
  } = product;

  const reviews = Array.isArray(product.reviews)
    ? product.reviews.map((review) => {
        const {
          _id,
          createdAt,
          updatedAt,
          __v,
          ...reviewData
        } = review;

        return reviewData;
      })
    : [];

  return {
    ...productData,

    isNewArrival: Boolean(
      isNew ?? product.isNewArrival,
    ),

    reviews,
  };
}

function validateProduct(product) {
  if (
    !product ||
    !String(product.name || "").trim()
  ) {
    return false;
  }

  if (
    product.price == null ||
    product.price === "" ||
    !Number.isFinite(Number(product.price)) ||
    Number(product.price) < 0
  ) {
    return false;
  }

  const discount = Number(
    product.discount ?? 0,
  );

  if (
    !Number.isFinite(discount) ||
    discount < 0 ||
    discount > 100
  ) {
    return false;
  }

  function stockValid(value) {
    if (Array.isArray(value)) {
      return false;
    }

    if (
      value &&
      typeof value === "object"
    ) {
      return Object.values(value).every(
        stockValid,
      );
    }

    return (
      value != null &&
      value !== "" &&
      Number.isSafeInteger(Number(value)) &&
      Number(value) >= 0
    );
  }

  const variants = product.variants;

  if (
    variants != null &&
    (
      typeof variants !== "object" ||
      Array.isArray(variants)
    )
  ) {
    return false;
  }

  return variants &&
    Object.keys(variants).length
    ? stockValid(variants)
    : stockValid(product.stock ?? 0);
}

export default function CatalogProvider({
  children,
}) {
  const { user, token } = useAuth();
  const { pathname, search } = useLocation();
  const path = publicProductRoute(pathname, search, STOREFRONT_COLLECTIONS);
  const page = Math.max(1, Math.min(10000, Number.parseInt(new URLSearchParams(search).get("page"), 10) || 1));
  // ImportRepair explicitly checks store visibility once a published revision is ready.
  // Opening, monitoring or refocusing the importer needs only its own job data.
  const separate = /^\/promotions\/[^/]+\/?$/.test(pathname) ||
    /^\/(?:brands|compare)\/?$/.test(pathname) ||
    /^\/admin\/automatic-brand-importer\/?$/.test(pathname) ||
    /^\/(?:supplier|admin\/marketplace)(?:\/|$)/.test(pathname);

  // A cold search may finish loading its public index while the app downloads.
  // Render those same normalized rows immediately, including a valid empty index.
  const [products, setProducts] = useState(() => {
    const index = path === "/products" && !separate && startupProductData(path);
    if (!Array.isArray(index?.products) || index.view === "cards") return awaitingIndex;
    try { return activeProducts(index.products); }
    catch { return awaitingIndex; } // Use the regular retry/error path.
  });

  const [loading, setLoading] = useState(products === awaitingIndex);
  const [loaded, setLoaded] = useState(products !== awaitingIndex);

  const [refreshing, setRefreshing] =
    useState(false);

  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");

  const productsRef = useRef(products);
  const mounted = useRef(false);

  const requestVersion = useRef(0);
  const inFlight = useRef(null);

  const loadedRef = useRef(loaded);
  const lastRefresh = useRef(loaded ? window.__gymdrobeCatalogueRequest?.receivedAt || Date.now() : 0);
  const previousPath = useRef(null);
  const route = usePublicProductRoute(path, page, normalizeProduct, loaded && Date.now() - lastRefresh.current < CATALOG_REFRESH_MS);

  const saveLock = useRef(false);

  const session =
    `${user?.id || user?._id || "guest"}:${token || ""}:${user?.role || ""}`;

  const sessionRef = useRef(session);
  sessionRef.current = session;

  useEffect(() => {
    mounted.current = true;
    if (loadedRef.current && window.__gymdrobeCatalogueRequest?.path === "/products") {
      // The provider now owns this index. Release the original JSON and response.
      delete window.__gymdrobeCatalogueRequest;
    }

    return () => {
      mounted.current = false;
    };
  }, []);

  const refreshProducts = useCallback((fresh = true) => {
    // Share a running request instead of starting
    // duplicate catalogue requests.
    if (
      inFlight.current?.version ===
      requestVersion.current
    ) {
      return inFlight.current.promise;
    }

    const version =
      ++requestVersion.current;

    if (mounted.current) {
      // Loading blocks the page only before the
      // first successful catalogue response.
      setLoading(!loadedRef.current);

      setRefreshing(loadedRef.current);
      setError("");
    }

    const promise = (async () => {
      try {
        const data = await getProducts({ fresh: fresh !== false });

        if (!Array.isArray(data)) {
          throw new Error(
            "The catalog response was invalid. Please retry.",
          );
        }

        const next = activeProducts(data);

        if (
          !mounted.current ||
          version !== requestVersion.current
        ) {
          return productsRef.current;
        }

        productsRef.current = next;
        loadedRef.current = true;

        lastRefresh.current = Date.now();

        setProducts(next);
        setLoaded(true);

        return next;
      } catch (failure) {
        if (
          mounted.current &&
          version === requestVersion.current
        ) {
          setError(
            failure.message ||
              "Unable to load products.",
          );
        }

        // Preserve the previous successful
        // catalogue when the connection fails.
        return [];
      } finally {
        if (
          inFlight.current?.version === version
        ) {
          inFlight.current = null;
        }

        if (
          mounted.current &&
          version === requestVersion.current
        ) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    })();

    inFlight.current = {
      version,
      promise,
    };

    return promise;
  }, []);

  const ensureProducts = useCallback(() => loadedRef.current && Date.now() - lastRefresh.current < CATALOG_REFRESH_MS
    ? Promise.resolve(productsRef.current) : refreshProducts(false), [refreshProducts]);

  useEffect(() => {
    const before = previousPath.current;

    previousPath.current = pathname;

    const changedRoute =
      before !== pathname;

    const needsRefresh =
      !loadedRef.current ||
      (
        changedRoute &&
        (
          availabilityRoute(before || "") ||
          availabilityRoute(pathname) ||
          Date.now() - lastRefresh.current >=
            CATALOG_REFRESH_MS
        )
      );

    if (!route.active && !separate && needsRefresh) {
      refreshProducts(availabilityRoute(pathname));
    }
  }, [pathname, route.active, separate, refreshProducts]);

  useEffect(() => {
    let timer;

    function scheduleRefresh(event) {
      if (separate) return;
      if (
        document.visibilityState === "hidden"
      ) {
        return;
      }

      // Don't replace an expanded grid with its first page on a timer or
      // reconnect. The grid retries continuations and detail/checkout revalidate.
      if (route.expanded && !loadedRef.current &&
          (!event || ["online", "focus", "visibilitychange"].includes(event.type))) return;

      // The open supplier detail has its own deadline-aware refresh. Avoid
      // competing timers or clearing a valid selection during reconnect.
      if (route.monitoring && (!event || ["focus", "online", "visibilitychange"].includes(event.type))) return;

      const force =
        event?.type === "storage" ||
        event?.type === "online" ||
        event?.type ===
          "gymdrobe-orders-updated" ||
        event?.type ===
          "gymdrobe-catalog-updated";

      if (
        !force &&
        loadedRef.current &&
        Date.now() - lastRefresh.current <
          FOCUS_REFRESH_MS
      ) {
        return;
      }

      clearTimeout(timer);

      timer = setTimeout(() => {
        if (force) {
          clearPublicProductReads();
          route.invalidate();
        }
        if (route.active && (route.direct || !loadedRef.current)) route.refresh();
        if (!route.active || loadedRef.current) refreshProducts();
      }, 150);
    }

    function syncStorage(event) {
      if (
        event.key === null ||
        event.key === "gymdrobe-orders" ||
        event.key ===
          "gymdrobe-catalog-updated"
      ) {
        scheduleRefresh(event);
      }
    }

    window.addEventListener(
      "gymdrobe-orders-updated",
      scheduleRefresh,
    );

    window.addEventListener(
      "gymdrobe-catalog-updated",
      scheduleRefresh,
    );

    window.addEventListener(
      "storage",
      syncStorage,
    );

    window.addEventListener(
      "focus",
      scheduleRefresh,
    );

    window.addEventListener(
      "online",
      scheduleRefresh,
    );

    document.addEventListener(
      "visibilitychange",
      scheduleRefresh,
    );

    const interval = setInterval(
      scheduleRefresh,
      CATALOG_REFRESH_MS,
    );

    return () => {
      clearTimeout(timer);
      clearInterval(interval);

      window.removeEventListener(
        "gymdrobe-orders-updated",
        scheduleRefresh,
      );

      window.removeEventListener(
        "gymdrobe-catalog-updated",
        scheduleRefresh,
      );

      window.removeEventListener(
        "storage",
        syncStorage,
      );

      window.removeEventListener(
        "focus",
        scheduleRefresh,
      );

      window.removeEventListener(
        "online",
        scheduleRefresh,
      );

      document.removeEventListener(
        "visibilitychange",
        scheduleRefresh,
      );
    };
  }, [refreshProducts, route.active, route.direct, route.refresh, route.invalidate, route.monitoring, route.expanded, separate]);

  useEffect(() => {
    const warmDestination = event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button > 0) return;
      const link = event.target.closest?.("a[href]");
      if (!link || link.origin !== location.origin) return;
      const target = publicProductRoute(link.pathname, link.search, STOREFRONT_COLLECTIONS);
      if (target === "/products") ensureProducts();
      else if (target && (!target.startsWith("/products?") || !loadedRef.current || Date.now() - lastRefresh.current >= CATALOG_REFRESH_MS)) route.load(target);
    };
    document.addEventListener("pointerdown", warmDestination, true);
    return () => document.removeEventListener("pointerdown", warmDestination, true);
  }, [ensureProducts, route.load]);

  const getLatestProducts = useCallback(
    () => loadedRef.current ? productsRef.current.map(row => {
      const cached = route.lookup(row.id);
      return cached?.detailed && cached.time > lastRefresh.current ? cached.row : row;
    }) : route.allKnown(),
    [route.allKnown, route.lookup],
  );

  const saveProduct = useCallback(
    async (product) => {
      if (saveLock.current) {
        return false;
      }

      if (
        !token ||
        user?.role !== "admin"
      ) {
        setSaveError(
          "Sign in with an admin account to save products.",
        );

        return false;
      }

      if (!validateProduct(product)) {
        setSaveError(
          "Check the product name, price, discount and whole-number stock quantities.",
        );

        return false;
      }

      const savingSession = session;

      saveLock.current = true;
      setSaveError("");

      try {
        const nextProduct =
          structuredClone(product);

        nextProduct.stock = getTotalStock({
          ...nextProduct,
          stockStatus: undefined,
        });

        const suppliedId =
          product._id || product.id;

        const existing =
          productsRef.current.find(
            (item) =>
              suppliedId &&
              (
                String(item.id) ===
                  String(suppliedId) ||
                String(item._id) ===
                  String(suppliedId)
              ),
          );

        const apiData =
          prepareForApi(nextProduct);

        const id =
          existing?._id ||
          existing?.id ||
          product._id ||
          (
            /^[a-f0-9]{24}$/i.test(
              String(suppliedId || ""),
            )
              ? suppliedId
              : null
          );

        const response = id
          ? await updateProduct(
              token,
              id,
              apiData,
            )
          : await createProduct(
              token,
              apiData,
            );

        const savedProduct =
          normalizeProduct(
            response?.product,
          );

        if (!savedProduct) {
          throw new Error(
            "The save response did not include a product. Refresh the admin list before retrying.",
          );
        }

        if (
          !mounted.current ||
          sessionRef.current !==
            savingSession
        ) {
          return false;
        }

        // An older catalogue response must not
        // replace this acknowledged update.
        requestVersion.current++;

        const current = productsRef.current;

        const exists = current.some(
          (item) =>
            String(item.id) ===
            String(savedProduct.id),
        );

        const next = (
          exists
            ? current.map((item) =>
                String(item.id) ===
                String(savedProduct.id)
                  ? savedProduct
                  : item,
              )
            : [...current, savedProduct]
        ).filter(
          (item) => item.isActive,
        );

        productsRef.current = next;

        setProducts(next);
        setLoading(false);

        // Refresh the complete public catalogue
        // after the save is acknowledged.
        await refreshProducts();

        return true;
      } catch (failure) {
        if (
          mounted.current &&
          sessionRef.current ===
            savingSession
        ) {
          setSaveError(
            failure.message ||
              "Unable to save the product.",
          );
        }

        return false;
      } finally {
        saveLock.current = false;
      }
    },
    [
      token,
      user?.role,
      session,
      refreshProducts,
    ],
  );

  const visible = loaded ? products : route.cardPage ? route.rows : route.direct ? route.allKnown() : products;
  const homeProducts = route.cardPage ? route.rows : [];
  const value = useMemo(
    () => ({
      products: visible,
      homeProducts,
      publicRoute: route,
      ensureProducts,
      loading: separate ? false : route.active ? !route.ready && !loaded : loading,
      loaded,
      refreshing,
      fullCatalogError: error,
      fullCatalogLoading: loading || refreshing,
      error: route.active ? route.error?.message || "" : error,
      saveError,

      catalogReady:
        loaded && !loading && !error,

      saveProduct,
      refreshProducts,
      getLatestProducts,
    }),
    [
      visible, homeProducts, route, ensureProducts, separate,
      loading,
      loaded,
      refreshing,
      error,
      saveError,
      saveProduct,
      refreshProducts,
      getLatestProducts,
    ],
  );

  return (
    <CatalogContext.Provider value={value}>
      {children}
    </CatalogContext.Provider>
  );
}

export function useCatalog() {
  const context = useContext(CatalogContext);

  if (!context) {
    throw new Error(
      "CatalogProvider is missing.",
    );
  }

  return context;
}