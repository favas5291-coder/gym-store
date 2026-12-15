import { syncCart } from "../services/inbox.js";
import {activity as reminderActivity,selections as reminderSelections} from "../services/shoppingReminders.js";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  commercePayload,
  trackEvent,
} from "../utils/analytics.js";

import { useCatalog } from "./CatalogContext.jsx";
import { useAuth } from "./AuthContext.jsx";

import {
  getCartItemKey,
  getKitGroup,
  groupCartItems,
  normalizeCartItem,
  revalidateCart,
  validateCartItem,
} from "../utils/cartUtils.js";

import {
  readStorage,
  writeStorage,
} from "../utils/storage.js";

import {
  shoppingKey,
  readSession,
  writeSession,
} from "../utils/shopperStorage.js";

import { resolveCoupon } from "../utils/orderCalculations.js";
import { colorRows, savedColor, wishlistColors, wishlistColorsKey } from "../utils/wishlistColors.js";
import { shoppingSyncEnabled, compactShopping, recordShoppingChange, initializeShoppingJournal, appendShopping, shoppingChanges, journalPrefix } from "../utils/shoppingJournal.js";

const StoreContext = createContext(null);

function readArray(key) {
  const saved = readStorage(key, []);
  return Array.isArray(saved) ? saved.filter(Boolean) : [];
}

function readBuyNow(key) {
  const saved = readSession(key, []);
  return Array.isArray(saved) ? saved[0] || null : null;
}

function idsFor(value) {
  const values =
    value && typeof value === "object"
      ? [value.id, value._id, value.legacyId]
      : [value];

  return values
    .filter(
      (id) =>
        ["string", "number"].includes(typeof id) &&
        String(id).trim(),
    )
    .map(String);
}

function wishlistIds(rows) {
  return [
    ...new Set(
      (Array.isArray(rows) ? rows : []).flatMap(
        (item) => idsFor(item).slice(0, 1),
      ),
    ),
  ];
}

function findProduct(products, value) {
  const ids = new Set(idsFor(value));

  return (Array.isArray(products) ? products : []).find(
    (product) =>
      product &&
      idsFor(product).some((id) => ids.has(id)),
  );
}

function resolveWishlist(saved, products, colors) {
  const ids = new Set(wishlistIds(saved));

  return (Array.isArray(products) ? products : []).filter(
    (product) =>
      product &&
      product.isActive !== false &&
      idsFor(product).some((id) => ids.has(id)),
  ).map(product => {
    const color = savedColor(product, colors.get(String(product.id)));
    return color ? { ...product, wishlistColor: color } : product;
  });
}

function sameValue(a, b) {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function makeMemory() {
  return {
    cart: [],
    wishlist: [],
    wishlistColors: null,
    coupon: null,
    buyNow: null,
    cartMemory: false,
    wishlistMemory: false,
    couponMemory: false,
    buyNowMemory: false,
  };
}

function validateBagQuantity(
  product,
  quantity,
  size,
  color,
  rows,
  replacingKey,
) {
  const result = validateCartItem(
    product,
    quantity,
    size,
    color,
  );

  if (!result.valid) return result;

  const hasVariantInventory =
    product.variants &&
    typeof product.variants === "object" &&
    !Array.isArray(product.variants) &&
    Object.keys(product.variants).length > 0;

  const ids = new Set(idsFor(product));

  const otherQuantity = rows.reduce((sum, row) => {
    if (
      !row ||
      getCartItemKey(row) === replacingKey ||
      !idsFor(row).some((id) => ids.has(id))
    ) {
      return sum;
    }

    if (
      hasVariantInventory &&
      (
        String(row.selectedSize ?? "") !== String(size ?? "") ||
        String(row.selectedColor ?? "") !== String(color ?? "")
      )
    ) {
      return sum;
    }

    return sum + Number(row.quantity || 0);
  }, 0);

  const remaining = Math.max(
    0,
    result.stock - otherQuantity,
  );

  if (Number(quantity) > remaining) {
    return {
      valid: false,
      stock: result.stock,
      message:
        product.availabilityOptions?.length ? "Limit one per selection across your bag." : `Only ${remaining} available for this selection after the other options in your bag.`,
    };
  }

  return result;
}

function trackShopping(name, rows) {
  try {
    trackEvent(name, commercePayload(rows));
  } catch {
    // Analytics failure must not interrupt shopping.
  }
}

export default function StoreProvider({ children }) {
  const { user, token, loading: authLoading } = useAuth();
  const memoryByScope = useRef(new Map());

  const keys = {
    cart: shoppingKey("gymdrobe-cart", user),
    wishlist: shoppingKey("gymdrobe-wishlist", user),
    colors: shoppingKey(wishlistColorsKey, user),
    coupon: shoppingKey("gymdrobe-coupon", user),
    buyNow: shoppingKey("gymdrobe-buy-now", user),
  };

  const scope = JSON.stringify([
    keys.cart,
    keys.wishlist,
    keys.coupon,
    keys.buyNow,
  ]);

  if (!memoryByScope.current.has(scope)) {
    memoryByScope.current.set(scope, makeMemory());
  }

  return (
    <ScopedStoreProvider
      key={scope}
      user={user}
      token={token}
      authLoading={Boolean(authLoading)}
      keys={keys}
      memory={memoryByScope.current.get(scope)}
    >
      {children}
    </ScopedStoreProvider>
  );
}

function ScopedStoreProvider({
  children,
  user,
  token,
  authLoading,
  keys,
  memory,
}) {
  const {
    products,
    loading,
    loaded,
    error,
    getLatestProducts, publicRoute,
  } = useCatalog();

  const cartKey = keys.cart;
  const wishlistKey = keys.wishlist;
  const colorsKey = keys.colors;
  const couponKey = keys.coupon;
  const buyNowKey = keys.buyNow;

  const catalogReady =
    !loading &&
    !error &&
    loaded !== false &&
    Array.isArray(products);

  const mounted = useRef(true);
  const kitSaveLock = useRef(false);
  const syncEngine = useRef(null);
  const syncCallbacks = useRef({});
  const [shoppingSyncStatus, setShoppingSyncStatus] = useState("local");
  const authLoadingRef = useRef(authLoading);
  authLoadingRef.current = authLoading;

  const [cart, setCartState] = useState(() => {
    const value = memory.cartMemory
      ? memory.cart
      : readArray(cartKey);

    memory.cart = value;
    return value;
  });

  const [savedWishlist, setWishlistState] = useState(() => {
    const value = memory.wishlistMemory
      ? memory.wishlist
      : wishlistIds(readArray(wishlistKey));

    memory.wishlist = value;
    return value;
  });

  const [coupon, setCouponState] = useState(() => {
    const value = memory.couponMemory
      ? memory.coupon
      : resolveCoupon(readStorage(couponKey, null));

    memory.coupon = value;
    return value;
  });

  const [buyNowItem, setBuyNowItem] = useState(() => {
    const value = memory.buyNowMemory
      ? memory.buyNow
      : readBuyNow(buyNowKey);

    memory.buyNow = value;
    return value;
  });

  const [toast, setToast] = useState(null);
  const toastId = useRef(0);

  const [colors, setColors] = useState(() => wishlistColors(memory.wishlistColors ?? readArray(colorsKey)));
  const wishlist = useMemo(
    () => resolveWishlist(savedWishlist, products, colors),
    [savedWishlist, products, colors],
  );

  function saveColors(nextIds, product, color) {
    const rows = memory.wishlistColors ?? readArray(colorsKey);
    const current = wishlistColors(rows);
    const keep = new Set(nextIds);
    for (const id of current.keys()) if (!keep.has(id)) current.delete(id);
    if (product) {
      const id = idsFor(product)[0];
      if (keep.has(id) && savedColor(product, color)) current.set(id, color);
      else current.delete(id);
    }
    const next = colorRows(current);
    if (!sameValue(rows, next)) {
      memory.wishlistColors = writeStorage(colorsKey, next) ? null : next;
      setColors(current);
    }
  }

  const notify = useCallback((message, type = "success") => {
    if (!mounted.current) return;

    setToast({
      message,
      type,
      id: ++toastId.current,
    });
  }, []);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const deleted = event => {
      if (String(event.detail?.userId) !== String(user?.id)) return;
      syncEngine.current?.dispose();
      Object.assign(memory, makeMemory());
      setColors(new Map());
      setCartState([]); setWishlistState([]); setCouponState(null); setBuyNowItem(null);
      setShoppingSyncStatus("local");
    };
    window.addEventListener("gymdrobe-account-deleted", deleted);
    return () => window.removeEventListener("gymdrobe-account-deleted", deleted);
  }, [user?.id, memory]);

  useEffect(() => {
    if (!toast) return;

    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast?.id]);

  const latestProducts = useCallback(() => {
    const value =
      typeof getLatestProducts === "function"
        ? getLatestProducts()
        : products;

    return Array.isArray(value) ? value : null;
  }, [getLatestProducts, products]);

  const accountAvailable = useCallback(() => {
    if (!mounted.current) return false;

    if (authLoading) {
      notify(
        "Checking your account. Please wait a moment.",
        "info",
      );
      return false;
    }

    return true;
  }, [authLoading, notify]);

  const requireCatalog = useCallback((product, allowSummary = false) => {
    if (!accountAvailable()) return false;

    const record = product && publicRoute.lookup(product.id ?? product._id);
    if ((record && (record.detailed || allowSummary)) || (catalogReady && latestProducts() !== null)) {
      return true;
    }

    notify(
      error
        ? "Products could not be loaded. Please retry before changing your bag."
        : "Products are loading. Please wait a moment.",
      error ? "error" : "info",
    );

    return false;
  }, [
    accountAvailable,
    catalogReady,
    latestProducts, publicRoute.lookup,
    error,
    notify,
  ]);

  const rawCart = useCallback(() => {
    if (!mounted.current) return [];

    return memory.cartMemory
      ? memory.cart
      : readArray(cartKey);
  }, [memory, cartKey]);

  const latestCart = useCallback(() => {
    const rows = rawCart();
    const catalogue = latestProducts();

    if (catalogReady && catalogue !== null) {
      return revalidateCart(rows, catalogue).cart;
    }

    return rows;
  }, [rawCart, catalogReady, latestProducts]);

  const rawWishlist = useCallback(() => memory.wishlistMemory
    ? memory.wishlist : wishlistIds(readArray(wishlistKey)), [memory, wishlistKey]);

  const recordForSync = useCallback((beforeCart, beforeWishlist, nextCart, nextWishlist) => {
    if (!shoppingSyncEnabled() || !user?.id) return;
    try {
      const pending = recordShoppingChange(user, compactShopping(beforeCart, beforeWishlist), compactShopping(nextCart, nextWishlist));
      if (pending) setShoppingSyncStatus(navigator.onLine === false ? "offline" : "syncing");
    } catch {
      syncEngine.current?.pause();
      setShoppingSyncStatus("storage");
      notify("Your changes are kept for this visit. Review account saving before syncing.", "warning");
    }
  }, [user?.id, notify]);

  syncCallbacks.current = {
    snapshot: () => compactShopping(rawCart(), rawWishlist()),
    publish: state => {
      if (!mounted.current || authLoadingRef.current || !catalogReady) return;
      const catalogue = latestProducts();
      if (!Array.isArray(catalogue)) return;
      const photos = new Map(rawCart().map(item => [getCartItemKey(item), item.selectedPhoto]));
      const rows = state.cart.flatMap(row => {
        const product = findProduct(catalogue, row.productId);
        if (!product) return [];
        if (row.kitGroup && !getKitGroup({ kitGroup: row.kitGroup })) throw new Error("The saved kit choices need review.");
        const key = getCartItemKey({...row, id: row.productId});
        return [normalizeCartItem(product, row.quantity, row.selectedSize, row.selectedColor, row.kitGroup, photos.get(key))];
      });
      const checked = revalidateCart(rows, catalogue);
      const corrections = shoppingChanges({ cart: state.cart, wishlist: state.wishlist }, compactShopping(checked.cart, state.wishlist));
      if (corrections.length) appendShopping(user, corrections);
      memory.cart = checked.cart;
      memory.cartMemory = !writeStorage(cartKey, checked.cart);
      memory.wishlist = [...state.wishlist];
      memory.wishlistMemory = !writeStorage(wishlistKey, state.wishlist);
      saveColors(state.wishlist);
      setCartState(checked.cart);
      setWishlistState(state.wishlist);
      if (checked.changes.length) notify("Your bag was updated to current prices and available stock.", "info");
    },
  };

  useEffect(() => {
    if (!shoppingSyncEnabled() || !user?.id || !token || authLoading || !catalogReady) return;
    let disposed = false, engine;
    const run = () => { if (!disposed && document.visibilityState !== "hidden" && navigator.onLine !== false) void engine?.flush(); };
    const storageChanged = event => { if (!event.key || event.key.startsWith(journalPrefix(user))) run(); };
    Promise.all([import("../utils/shoppingSync.js"), import("../services/shoppingApi.js")]).then(([{ createShoppingSync }, { shoppingApi }]) => {
      if (disposed) return;
      engine = createShoppingSync({ user, api: shoppingApi(token),
        snapshot: () => syncCallbacks.current.snapshot(),
        publish: state => { if (!disposed) syncCallbacks.current.publish(state); },
        status: status => { if (!disposed) setShoppingSyncStatus(status); },
      });
      syncEngine.current = engine;
      run();
    }).catch(() => { if (!disposed) setShoppingSyncStatus("storage"); });
    for (const event of ["online", "focus", "gymdrobe-shopping-change"]) window.addEventListener(event, run);
    window.addEventListener("storage", storageChanged);
    document.addEventListener("visibilitychange", run);
    const timer = setInterval(run, 30000);
    return () => {
      disposed = true;
      engine?.dispose();
      if (syncEngine.current === engine) syncEngine.current = null;
      clearInterval(timer);
      for (const event of ["online", "focus", "gymdrobe-shopping-change"]) window.removeEventListener(event, run);
      window.removeEventListener("storage", storageChanged);
      document.removeEventListener("visibilitychange", run);
    };
  }, [user?.id, token, authLoading, catalogReady]);

  const commitCart = useCallback((next, meaningful=true) => {
    if (!accountAvailable()) return false;

    const wishes = rawWishlist();
    if (meaningful) syncCart(token, reminderSelections(next));
    if(meaningful)reminderActivity(token,{kind:"cart",cart:reminderSelections(next),removed:reminderSelections(rawCart()).filter(row=>!next.some(x=>(x._id||x.id)===row.id))});
    recordForSync(rawCart(), wishes, next, wishes);

    const saved = writeStorage(cartKey, next);

    memory.cart = next;
    memory.cartMemory = !saved;
    setCartState(next);

    if (!saved) {
      notify(
        "Bag updated for this visit. Browser storage is unavailable.",
        "warning",
      );
    }

    return saved;
  }, [accountAvailable, cartKey, memory, notify, rawCart, rawWishlist, recordForSync, token]);

  const refreshBuyNow = useCallback((item) => {
    if (!accountAvailable()) return false;

    const next = item || null;
    const saved = writeSession(
      buyNowKey,
      next ? [next] : [],
    );

    memory.buyNow = next;
    memory.buyNowMemory = !saved;
    setBuyNowItem(next);

    if (!saved) {
      notify(
        "Buy Now updated for this visit. Browser session storage is unavailable.",
        "warning",
      );
    }

    return saved;
  }, [accountAvailable, buyNowKey, memory, notify]);

  const clearBuyNow = useCallback(
    () => refreshBuyNow(null),
    [refreshBuyNow],
  );

  useEffect(() => {
    if (authLoading || !catalogReady) return;

    const savedCart = rawCart();
    const checked = revalidateCart(savedCart, products);

    memory.cart = checked.cart;
    setCartState(checked.cart);

    if (!sameValue(savedCart, checked.cart)) {
      const saved = commitCart(checked.cart,false);

      if (saved && checked.changes.length) {
        notify(
          "Your bag was updated to current prices and available stock.",
          "info",
        );
      }
    }

    const savedBuyNow = memory.buyNowMemory
      ? memory.buyNow
      : readBuyNow(buyNowKey);

    const nextBuyNow = savedBuyNow
      ? revalidateCart([savedBuyNow], products).cart[0] || null
      : null;

    memory.buyNow = nextBuyNow;
    setBuyNowItem(nextBuyNow);

    if (!sameValue(savedBuyNow, nextBuyNow)) {
      refreshBuyNow(nextBuyNow);
    }
  }, [
    authLoading,
    catalogReady,
    products,
    rawCart,
    commitCart,
    refreshBuyNow,
    buyNowKey,
    memory,
    notify,
  ]);

  useEffect(() => {
    function sync(event) {
      if (!mounted.current || authLoading) return;

      if (
        event.storageArea &&
        event.storageArea !== window.localStorage
      ) {
        return;
      }

      if (
        (event.key === cartKey || event.key === null) &&
        !memory.cartMemory
      ) {
        const rows = readArray(cartKey);
        const catalogue = latestProducts();

        const checked =
          catalogReady && catalogue !== null
            ? revalidateCart(rows, catalogue)
            : { cart: rows, changes: [] };

        memory.cart = checked.cart;
        setCartState(checked.cart);

        if (!sameValue(rows, checked.cart)) {
          commitCart(checked.cart,false);
        }
      }

      if ((event.key === colorsKey || event.key === null) && !memory.wishlistColors) {
        setColors(wishlistColors(readArray(colorsKey)));
      }
      if (
        (event.key === wishlistKey || event.key === null) &&
        !memory.wishlistMemory
      ) {
        const next = wishlistIds(readArray(wishlistKey));
        memory.wishlist = next;
        setWishlistState(next);
      }

      if (
        (event.key === couponKey || event.key === null) &&
        !memory.couponMemory
      ) {
        const next = resolveCoupon(
          readStorage(couponKey, null),
        );

        memory.coupon = next;
        setCouponState(next);
      }
    }

    window.addEventListener("storage", sync);

    return () => {
      window.removeEventListener("storage", sync);
    };
  }, [
    authLoading,
    cartKey,
    wishlistKey,
    colorsKey,
    couponKey,
    catalogReady,
    latestProducts,
    commitCart,
    memory,
  ]);

  function setCart(value) {
    if (!requireCatalog()) return false;

    const next =
      typeof value === "function"
        ? value(latestCart())
        : value;

    if (!Array.isArray(next)) {
      notify(
        "Your bag could not be updated. Please retry.",
        "error",
      );
      return false;
    }

    const existingGroups = groupCartItems(rawCart()).filter(
      (row) => row.type === "kit",
    );

    const proposedGroups = groupCartItems(next).filter(
      (row) => row.type === "kit",
    );

    const signature = (group) =>
      JSON.stringify(
        group.items
          .map((row) => [
            getCartItemKey(row),
            Number(row.quantity),
            getKitGroup(row)?.kitId,
            getKitGroup(row)?.version,
          ])
          .sort((a, b) =>
            String(a[0]).localeCompare(String(b[0])),
          ),
      );

    for (const group of proposedGroups) {
      const previous = existingGroups.find(
        (row) => row.id === group.id,
      );

      if (
        !previous ||
        signature(previous) !== signature(group)
      ) {
        notify(
          "Edit a Fitness Kit in the kit builder. Its components cannot be changed individually.",
          "error",
        );
        return false;
      }
    }

    for (const group of existingGroups) {
      if (
        proposedGroups.some((row) => row.id === group.id)
      ) {
        continue;
      }

      for (const component of group.items) {
        const {
          kitGroup: ignored,
          ...plainComponent
        } = component;

        const componentKey = getCartItemKey(plainComponent);

        const total = (rows) =>
          rows
            .filter(
              (row) =>
                !getKitGroup(row) &&
                getCartItemKey(row) === componentKey,
            )
            .reduce(
              (sum, row) =>
                sum + Number(row.quantity || 0),
              0,
            );

        if (total(next) > total(rawCart())) {
          notify(
            "Remove or edit the complete Fitness Kit; its components cannot become individual bag items automatically.",
            "error",
          );
          return false;
        }
      }
    }

    const checked = revalidateCart(next, latestProducts());
    const saved = commitCart(checked.cart);

    if (saved && checked.changes.length) {
      notify(
        "Your bag was updated to current prices and available stock.",
        "info",
      );
    }

    return saved;
  }

  function addToCart(
    product,
    quantity = 1,
    size = null,
    color = null,
  ) {
    if (!requireCatalog(product)) return false;

    const canonical = findProduct(latestProducts(), product);

    const basic = validateCartItem(
      canonical,
      quantity,
      size,
      color,
    );

    if (!basic.valid) {
      notify(basic.message, "error");
      return false;
    }

    const rows = latestCart();

    const preview = normalizeCartItem(
      canonical,
      Number(quantity),
      size,
      color,
    );

    const itemKey = getCartItemKey(preview);

    const existing = rows.find(
      (row) => getCartItemKey(row) === itemKey,
    );

    const total =
      Number(quantity) + Number(existing?.quantity || 0);

    const check = validateBagQuantity(
      canonical,
      total,
      size,
      color,
      rows,
      itemKey,
    );

    if (!check.valid) {
      notify(check.message, "error");
      return false;
    }

    const item = normalizeCartItem(
      canonical,
      total,
      size,
      color,
      null,
      product.selectedPhoto || existing?.selectedPhoto,
    );

    const next = existing
      ? rows.map((row) =>
          getCartItemKey(row) === itemKey ? item : row,
        )
      : [...rows, item];

    const saved = commitCart(next);

    trackShopping("add_to_cart", [
      { ...item, quantity: Number(quantity) },
    ]);

    if (saved) notify("Added to your bag.");

    return true;
  }

  function updateQuantity(itemKey, quantity) {
    if (!requireCatalog()) return false;

    const rows = latestCart();

    const row = rows.find(
      (item) => getCartItemKey(item) === itemKey,
    );

    if (!row) {
      notify(
        "This bag item is no longer available.",
        "info",
      );
      return false;
    }

    if (getKitGroup(row)) {
      notify(
        "Edit the complete Fitness Kit to change its quantities or options.",
        "info",
      );
      return false;
    }

    const product = findProduct(latestProducts(), row);

    const check = validateBagQuantity(
      product,
      quantity,
      row.selectedSize,
      row.selectedColor,
      rows,
      itemKey,
    );

    if (!check.valid) {
      notify(check.message, "error");
      return false;
    }

    const updated = normalizeCartItem(
      product,
      quantity,
      row.selectedSize,
      row.selectedColor,
      null,
      row.selectedPhoto,
    );

    commitCart(
      rows.map((item) =>
        getCartItemKey(item) === itemKey
          ? updated
          : item,
      ),
    );

    const difference =
      updated.quantity - Number(row.quantity);

    if (difference !== 0) {
      trackShopping(
        difference > 0
          ? "add_to_cart"
          : "remove_from_cart",
        [{
          ...updated,
          quantity: Math.abs(difference),
        }],
      );
    }

    return true;
  }

  async function saveFitnessKit({
    kitId,
    version,
    selections,
    groupId = "",
    expectedGroupSignature = "",
  }) {
    if (kitSaveLock.current) {
      throw new Error(
        "A kit is already being saved. Please wait.",
      );
    }

    if (!requireCatalog()) {
      throw new Error(
        "Wait for your account and product catalogue to finish loading.",
      );
    }

    if (!Array.isArray(selections)) {
      throw new Error("Kit choices are missing.");
    }

    const chosen = JSON.parse(JSON.stringify(selections));
    const before = rawCart();
    const bagSignature = JSON.stringify(before);
    const replacing = Boolean(groupId);

    kitSaveLock.current = true;

    try {
      // Ordinary browsing and bag operations do not need the kit builder.
      // Lock before importing so two quick saves cannot race during loading.
      const [
        { getFitnessKit, quoteFitnessKit },
        { prepareKitCart, kitGroupSignature },
        { inspectKitSelections },
      ] = await Promise.all([
        import("../services/kitApi.js"),
        import("../utils/kitCart.js"),
        import("../utils/kitBuilder.js"),
      ]);

      if (replacing && (!expectedGroupSignature ||
          kitGroupSignature(before, groupId) !== expectedGroupSignature)) {
        throw new Error("This kit changed in your bag. Reopen it before saving edits.");
      }

      const data = await getFitnessKit(kitId);

      if (data.kit.version !== version) {
        throw new Error(
          "This kit template changed. Reload the kit and review your choices.",
        );
      }

      const checked = inspectKitSelections(
        data.kit,
        data.products,
        chosen,
      );

      if (checked.errors.length) {
        throw new Error(checked.errors.join(" "));
      }

      // Save choices only. Payment and final costs are
      // checked again during the future kit checkout flow.
      const quote = await quoteFitnessKit(
        data.kit,
        checked.selections,
      );

      if (
        !mounted.current ||
        authLoadingRef.current
      ) {
        throw new Error(
          "Your account changed while saving. Reopen your bag.",
        );
      }

      const current = rawCart();

      if (JSON.stringify(current) !== bagSignature) {
        throw new Error(
          "Your bag changed while the kit was being checked. Review your bag and retry.",
        );
      }

      const id =
        groupId || `kit_${crypto.randomUUID()}`;

      const prepared = prepareKitCart({
        cart: current,
        kit: data.kit,
        products: data.products,
        selections: chosen,
        quote,
        groupId: id,
        replacing,
      });

      const persisted = commitCart(prepared.cart);

      if (persisted) {
        notify(
          replacing
            ? "Fitness Kit changes saved to your bag."
            : "Fitness Kit added to your bag.",
        );
      }

      return {
        groupId: id,
        persisted,
        quote,
      };
    } finally {
      kitSaveLock.current = false;
    }
  }

  function removeKitFromCart(groupId) {
    if (!accountAvailable()) return false;

    const rows = rawCart();

    const removed = rows.filter(
      (row) => getKitGroup(row)?.id === groupId,
    );

    if (!removed.length) return false;

    const saved = commitCart(
      rows.filter(
        (row) => getKitGroup(row)?.id !== groupId,
      ),
    );

    trackShopping("remove_from_cart", removed);

    if (saved) {
      notify(
        "Fitness Kit removed from your bag.",
        "info",
      );
    }

    return true;
  }

  function removeFromCart(itemKey) {
    if (!accountAvailable()) return false;

    const rows = rawCart();

    const removed = rows.filter(
      (item) => getCartItemKey(item) === itemKey,
    );

    if (!removed.length) return false;

    const group = getKitGroup(removed[0]);

    if (group) {
      return removeKitFromCart(group.id);
    }

    const saved = commitCart(
      rows.filter(
        (item) => getCartItemKey(item) !== itemKey,
      ),
    );

    trackShopping("remove_from_cart", removed);

    if (saved) {
      notify("Removed from your bag.", "info");
    }

    return true;
  }

  function toggleWishlist(product, color) {
    if (!requireCatalog(product, true)) return false;

    const canonical = findProduct(
      latestProducts(),
      product,
    );

    if (!canonical || canonical.isActive === false) {
      notify(
        "This product is no longer available.",
        "error",
      );
      return false;
    }

    const rows = memory.wishlistMemory
      ? memory.wishlist
      : wishlistIds(readArray(wishlistKey));

    const ids = new Set(idsFor(canonical));
    const exists = rows.some((id) => ids.has(id));

    const next = exists
      ? rows.filter((id) => !ids.has(id))
      : [...rows, idsFor(canonical)[0]];

    const bag = rawCart();
    recordForSync(bag, rows, bag, next);

    const saved = writeStorage(wishlistKey, next);
    saveColors(next, canonical, color);

    memory.wishlist = next;
    memory.wishlistMemory = !saved;
    setWishlistState(next);

    notify(
      saved
        ? exists
          ? "Removed from wishlist."
          : "Saved to wishlist."
        : "Wishlist updated for this visit. Browser storage is unavailable.",
      saved ? "success" : "warning",
    );

    return saved;
  }

  function setCoupon(value) {
    if (!accountAvailable()) return false;

    const next = resolveCoupon(value);

    const saved = writeStorage(
      couponKey,
      next ? { code: next.code } : null,
    );

    memory.coupon = next;
    memory.couponMemory = !saved;
    setCouponState(next);

    if (!saved) {
      notify(
        "Coupon updated for this visit. Browser storage is unavailable.",
        "warning",
      );
    }

    return saved;
  }

  function buyNow(
    product,
    quantity = 1,
    size = null,
    color = null,
  ) {
    if (!requireCatalog(product)) return false;

    const canonical = findProduct(
      latestProducts(),
      product,
    );

    const result = validateCartItem(
      canonical,
      quantity,
      size,
      color,
    );

    if (!result.valid) {
      notify(result.message, "error");
      return false;
    }

    refreshBuyNow(
      normalizeCartItem(
        canonical,
        quantity,
        size,
        color,
        null,
        product.selectedPhoto,
      ),
    );

    return true;
  }

  return (
    <StoreContext.Provider
      value={{
        cart,
        setCart,
        addToCart,
        updateQuantity,
        removeFromCart,
        removeKitFromCart,
        saveFitnessKit,

        kitGroups: groupCartItems(cart).filter(
          (row) => row.type === "kit",
        ),

        kitCheckoutEnabled: false,

        wishlist,
        toggleWishlist,
        coupon,
        setCoupon,
        buyNowItem,
        buyNow,
        clearBuyNow,
        refreshBuyNow,
        notify,
        toast,
        closeToast: () => setToast(null),

        shoppingKey: (name) =>
          shoppingKey(name, user),

        latestCart,
        catalogReady,
        shoppingSyncStatus,
        retryShoppingSync: () => syncEngine.current?.flush(),
        useAccountShopping: () => syncEngine.current?.useAccount(),
        keepDeviceShopping: () => syncEngine.current?.keepDevice(),
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const value = useContext(StoreContext);

  if (!value) {
    throw new Error("StoreProvider is missing.");
  }

  return value;
}
