import BrandPrice from "./BrandPrice.jsx";
import { soldSizes } from "../utils/availabilityWatch.js";
import { ArrowRight } from "lucide-react";
import "./ProductColorImages.css";
import "./PurchaseFlow.css";

import {
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import {
  Link,
  useNavigate,
} from "react-router-dom";

import VirtualTryOnButton from "./virtual-try-on/VirtualTryOnButton.jsx";
import FitGuide from "./FitGuide.jsx";

import {
  Heart,
} from "./StorefrontShared.jsx";

import {
  useShoppingTools,
} from "../context/ShoppingToolsContext.jsx";

import {
  useStore,
} from "../context/StoreContext.jsx";

import {
  useCatalog,
} from "../context/CatalogContext.jsx";

import {
  getTotalStock,
  getVariantStock,
} from "../utils/cartUtils.js";

import {
  getDiscountedPrice,
  getOriginalPrice,
  getDiscountPercentage,
  marketplaceVariantPrice,
  money,
} from "../utils/productPricing.js";

import {
  buyingInformation,
  optionLabels,
  productList,
} from "../utils/productInformation.js";

import {
  MAX_PURCHASE_QUANTITY,
  bagQuantityMessage,
  defaultPurchaseColor,
  latestPurchaseProduct,
  orderableOffer,
  productPriceAvailable,
  productReference,
  purchaseKey,
  purchaseOptions,
  purchaseState,
} from "../utils/productPurchase.js";

const SWATCHES = {
  black: "#171717",
  white: "#fff",
  blue: "#2563eb",
  navy: "#172554",
  "navy blue": "#172554",
  "light blue": "#7dd3fc",
  grey: "#737373",
  gray: "#737373",
  charcoal: "#374151",
  red: "#dc2626",
  green: "#15803d",
  olive: "#657241",
  pink: "#f9a8d4",
  purple: "#7e22ce",
  yellow: "#facc15",
  orange: "#f97316",
  brown: "#854d0e",
  beige: "#dfcaa7",
  cream: "#fffdd0",
  maroon: "#800000",
};

function swatchColor(value) {
  return (
    SWATCHES[
      String(value).trim().toLowerCase()
    ] || null
  );
}

const touchTarget = {
  minHeight: 44,
  minWidth: 44,
};

function ProductOptionsContent({
  product: suppliedProduct,
  onAdded,
  onColorChange,
  onSizeChange,
  showSupporting = true,
}) {
  const {
    watches,
    watchProduct,
  } = useShoppingTools();

  const {
    addToCart,
    buyNow,
    cart,
    latestCart,
    wishlist,
    toggleWishlist,
    shoppingKey,
  } = useStore();

  const {
    products,
    loading,
    loaded,
    error: catalogError,
    catalogReady,
    getLatestProducts,
    publicRoute,
    refreshProducts,
  } = useCatalog();

  const targetId = String(productReference(suppliedProduct));
  const detailPath = "/products/" + encodeURIComponent(targetId) + "?view=detail";
  const detail = publicRoute.lookup(targetId);
  const scoped = Boolean(suppliedProduct.cardSummary || publicRoute.active);
  const detailError = publicRoute.readError(detailPath);
  const detailReady = scoped && detail?.detailed && !detailError;
  const product = detailReady ? {...detail.row, selectedPhoto: suppliedProduct.selectedPhoto, selectedColor: suppliedProduct.selectedColor,
    selectedSize: suppliedProduct.selectedSize} : suppliedProduct;
  useEffect(() => {
    if (suppliedProduct.cardSummary) publicRoute.load(detailPath);
  }, [suppliedProduct.cardSummary, detailPath, publicRoute.load]);
  const navigate = useNavigate();
  const instanceId = useId();

  const stockId = `stock-${instanceId}`;
  const errorId = `purchase-error-${instanceId}`;
  const quantityId = `quantity-${instanceId}`;

  const mounted = useRef(false);
  const actionLock = useRef(false);
  const lastAdded = useRef("");
  const sizeField = useRef(null);
  const colorField = useRef(null);
  const actionSlot = useRef(null);
  const [floatingActions, setFloatingActions] = useState(false);

  useEffect(() => {
    if (showSupporting || !actionSlot.current) return;
    const mobile = window.matchMedia("(max-width: 700px)");
    const options = actionSlot.current.closest(".product-options");
    const navigation = document.querySelector(".shopping-bottom-nav");
    const header = document.querySelector(".gd-nav");
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!mobile.matches || !actionSlot.current) return setFloatingActions(false);
      const bounds = actionSlot.current.getBoundingClientRect();
      const top = Math.max(0, header?.getBoundingClientRect().bottom || 0);
      const bottom = navigation?.getBoundingClientRect().top || window.innerHeight;
      // Move the same controls into thumb reach when the customer reaches
      // the options, and keep them visible past the inline controls.
      // Keep the initial gallery unobstructed, even on tall phones where options peek into view.
      const inOptions = window.scrollY > 0 && options?.getBoundingClientRect().top <= bottom - 92;
      setFloatingActions(inOptions && (bounds.top < top || bounds.bottom > bottom));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const observer = typeof ResizeObserver !== "undefined" && new ResizeObserver(schedule);
    if (observer && options) observer.observe(options);
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    mobile.addEventListener("change", schedule);
    return () => {
      if (observer) observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      mobile.removeEventListener("change", schedule);
    };
  }, [showSupporting]);

  function selectable(nextSize, nextColor) {
    return getVariantStock(product, nextSize, nextColor) > 0 &&
      (!product.variantPrices?.length || !!marketplaceVariantPrice(product, nextSize, nextColor));
  }

  const [selection, setSelection] = useState(() => {
    const initialColor =
      Array.isArray(product?.colors) &&
      product.colors.includes(
        product.selectedColor,
      )
        ? product.selectedColor
        : defaultPurchaseColor(product);

    const availableSizes = purchaseOptions(product?.sizes);

    const initialSize = availableSizes.length > 1
      ? availableSizes.includes(String(product?.selectedSize ?? ""))
        ? String(product.selectedSize)
        : null
      : availableSizes[0] ?? null;

    return {
      size: selectable(initialSize, initialColor) ? initialSize : null,
      requestedSize: initialSize,

      color: initialColor,
      quantity: "1",
    };
  });

  const {
    size,
    color,
    quantity,
  } = selection;

  const [guide, setGuide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [addedKey, setAddedKey] = useState("");

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const sizes = purchaseOptions(product?.sizes);
  const colors = purchaseOptions(product?.colors);
  const labels = optionLabels(product);
  const information = buyingInformation(product);

  const benefits = productList(
    product?.highlights,
  ).slice(0, 4);

  // A quick-add card can still be cached after a full catalogue refresh.
  // Never authorise a purchase from the summary while its detail is pending.
  const ready =
    detailReady || (!suppliedProduct.cardSummary && !detailError && (typeof catalogReady === "boolean"
      ? catalogReady
      : loaded === true &&
        !loading &&
        !catalogError));

  const removedColor = Boolean(color && !colors.includes(color));
  const removedSize = Boolean(size && !selectable(size, color));
  useEffect(() => {
    if (!ready || busy || (!removedColor && !removedSize)) return;
    // An open product may update while the customer is choosing. Clear a
    // stale selection in the URL and the form without substituting a size.
    changeSelection(removedColor
      ? { color: null, size: null, quantity: "1" }
      : { size: null, quantity: "1" });
  }, [ready, busy, removedColor, removedSize]);

  const state = purchaseState(
    product,
    size,
    color,
    quantity,
    ready,
  );

  const totalStock = getTotalStock(product);
  const sold = soldSizes(product, color);
  // A stocked colour can have no priced sizes. Keep the colour visible for
  // gallery previews, but only recommend combinations checkout can accept.
  const selectedColorUnavailable = Boolean(color && !hasPricedStock(color));
  const otherColors = ready && color ? colors.filter(option => option !== color) : [];
  const requestedSize = selection.requestedSize;
  const sameSize = !size && requestedSize && otherColors.length && !selectable(requestedSize, color)
    ? orderableOffer(product, otherColors, [requestedSize])
    : null;
  const alternative = !sameSize && selectedColorUnavailable && otherColors.length
    ? orderableOffer(product, otherColors)
    : null;
  const optionsIncomplete = Boolean(
    (sizes.length && !size) || (colors.length && !color),
  );
  const needVariantPrice = optionsIncomplete && Array.isArray(product.variantPrices) && product.variantPrices.length > 0;
  const variantPrices = needVariantPrice
    ? product.variantPrices.filter(row => row && (!size || size === row.size) && (!color || color === row.color) &&
      Number.isSafeInteger(row.customerUnitAmount) && row.customerUnitAmount > 0)
    : [];
  const availablePrices = variantPrices.filter(row => getVariantStock(product, row.size, row.color) > 0);
  // A price for a sold size cannot be used for a different, in-stock size.
  const amounts = (sold.length === (sizes.length || 1) || totalStock <= 0 ? variantPrices : availablePrices)
    .map(row => row.customerUnitAmount);
  const sellingPrice = amounts.length ? Math.min(...amounts) / 100 : getDiscountedPrice(product, size, color);
  const displayPrice = state.priceAvailable && (!needVariantPrice || amounts.length > 0);
  const showRange = new Set(amounts).size > 1;
  const originalPrice = getOriginalPrice(product, size, color);
  const discount = getDiscountPercentage(product, size, color);

  const productId = String(
    productReference(product),
  );

  const shopper = shoppingKey("gymdrobe-cart");
  const shopperRef = useRef(shopper);

  shopperRef.current = shopper;

  const selectionKey = purchaseKey(
    product,
    size,
    color,
    state.quantity,
    shopper,
  );

  const added =
    addedKey === selectionKey &&
    addedKey !== "";

  const showFitGuide =
    sizes.length > 0 &&
    labels.size === "Size";

  const showTryOn =
    labels.size === "Size" &&
    labels.color === "Colour";

  const saved = (
    Array.isArray(wishlist) ? wishlist : []
  ).some(
    (item) =>
      productId &&
      String(productReference(item)) === productId,
  );

  const watching = (
    Array.isArray(watches) ? watches : []
  ).some(
    (item) =>
      productId &&
      String(productReference(item)) === productId,
  );

  function changeSelection(update) {
    if (actionLock.current) {
      return;
    }

    if (
      Object.prototype.hasOwnProperty.call(
        update,
        "color",
      )
    ) {
      onColorChange?.(update.color, update.size);
    } else if (Object.hasOwn(update, "size")) {
      onSizeChange?.(update.size);
    }

    setSelection((current) => ({
      ...current,
      ...update,
      // Remember the last requested size only for an explicit alternative.
      // A colour change may clear the size but must never pick another one.
      requestedSize: update.size ?? current.requestedSize,
    }));

    setError("");
    setAddedKey("");

    lastAdded.current = "";
  }

  function hasPricedStock(nextColor) {
    return sizes.length
      ? sizes.some(nextSize => selectable(nextSize, nextColor))
      : selectable(null, nextColor);
  }

  function chooseColor(nextColor) {
    if (
      actionLock.current ||
      !colors.includes(String(nextColor))
    ) {
      return;
    }

    const nextSize = sizes.length === 1 ? sizes[0] : size;

    changeSelection({
      color: String(nextColor),
      size: selectable(nextSize, nextColor) ? nextSize : null,
      quantity: "1",
    });
  }

  function chooseSize(nextSize) {
    if (
      !sizes.includes(String(nextSize)) ||
      !selectable(nextSize, color)
    ) {
      return;
    }

    changeSelection({
      size: String(nextSize),
      quantity: "1",
    });
  }

  function handleTryOnSelection({
    color: nextColor,
    size: nextSize,
  } = {}) {
    const next = {
      size: sizes.length
        ? nextSize ?? size
        : null,

      color: colors.length
        ? nextColor ?? color
        : null,
    };

    const check = purchaseState(
      product,
      next.size,
      next.color,
      1,
      true,
    );

    if (!check.canBuy) {
      setError(check.message);
      return;
    }

    changeSelection({
      ...next,
      quantity: "1",
    });
  }

  async function purchase(mode) {
    if (
      actionLock.current ||
      (
        mode === "bag" &&
        lastAdded.current === selectionKey
      )
    ) {
      return;
    }

    if (!state.canBuy) {
      // The fieldset already describes the missing selection. Move focus
      // there without repeating that guidance below the purchase buttons.
      setError(optionsIncomplete ? "" : state.message);

      const target = colors.length && !color
        ? colorField.current
        : sizes.length && !size
          ? sizeField.current
          : null;

      if (target) {
        const reduceMotion = window.matchMedia(
          "(prefers-reduced-motion: reduce)",
        ).matches;

        target.scrollIntoView({
          block: "center",
          behavior: reduceMotion ? "auto" : "smooth",
        });

        target
          .querySelector(".option-list button:not(:disabled):not(.gd-color-unavailable)")
          ?.focus({ preventScroll: true });
      }

      return;
    }

    const catalogue =
      typeof getLatestProducts === "function"
        ? getLatestProducts()
        : products;

    const latest = latestPurchaseProduct(
      catalogue,
      product,
    );

    const check = purchaseState(
      latest,
      size,
      color,
      quantity,
      ready,
    );

    if (!check.canBuy) {
      setError(check.message);
      return;
    }

    if (
      !productPriceAvailable(product) ||
      getDiscountedPrice(latest, size, color) !== sellingPrice
    ) {
      setError(
        "The price changed. Check the updated product price before trying again.",
      );
      return;
    }

    if (mode === "bag") {
      const rows =
        typeof latestCart === "function"
          ? latestCart()
          : cart;

      const bagError = bagQuantityMessage(
        rows,
        latest,
        size,
        color,
        check.quantity,
      );

      if (bagError) {
        setError(bagError);
        return;
      }
    }

    actionLock.current = true;

    setBusy(true);
    setError("");

    const chosenProduct = suppliedProduct.selectedPhoto && suppliedProduct.selectedColor === color
      ? {...latest, selectedPhoto: suppliedProduct.selectedPhoto}
      : latest;
    try {
      const success = await (
        mode === "bag"
          ? addToCart(
              chosenProduct,
              check.quantity,
              size,
              color,
            )
          : buyNow(
              chosenProduct,
              check.quantity,
              size,
              color,
            )
      );

      if (
        !mounted.current ||
        shopperRef.current !== shopper
      ) {
        return;
      }

      if (success !== true) {
        setError(
          mode === "bag"
            ? "Your bag could not be updated. Check the availability message and your existing bag quantities, then try again."
            : "Checkout could not be prepared. Check availability and try again.",
        );

        return;
      }

      if (mode === "bag") {
        lastAdded.current = selectionKey;
        setAddedKey(selectionKey);
        onAdded?.();
      } else {
        navigate("/checkout?mode=buy-now");
      }
    } catch (failure) {
      if (mounted.current) {
        setError(
          typeof failure?.message === "string" &&
          failure.message
            ? failure.message
            : "The shopping action could not be completed. Please try again.",
        );
      }
    } finally {
      actionLock.current = false;

      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  let stockMessage =
    state.stock <= 0
      ? totalStock <= 0
        ? "Out of stock"
        : "This combination is unavailable. Choose another option."
      : product.availabilityOptions?.length
        ? "In stock · Limit one per selection"
      : state.stock <= 5
        ? `Only ${state.stock} available for this selection`
        : `${state.stock} available for this selection`;

  if (!state.canBuy) {
    stockMessage = state.message;
  }

  const sizeCount = sizes.length || 1;
  const stockLabel = sold.length === sizeCount ? "Out of stock" : "Unavailable";
  const buttonLabel = busy
    ? "Please wait…"
    : added
      ? "Added to bag"
      : information.deliveryUnavailable
        ? "Delivery unavailable"
        : !displayPrice
          ? "Price unavailable"
          : totalStock <= 0 || selectedColorUnavailable || (!optionsIncomplete && state.stock <= 0)
            ? stockLabel
            : "Add to Bag";

  const purchaseDisabled =
    busy ||
    !ready ||
    product?.isActive === false ||
    product?.catalogueOnly ||
    product?.purchasable === false ||
    product?.purchaseEligible === false ||
    information.deliveryUnavailable ||
    !displayPrice ||
    totalStock <= 0 ||
    selectedColorUnavailable ||
    (!state.canBuy && !optionsIncomplete);

  if (optionsIncomplete && !purchaseDisabled) {
    const label = colors.length && !color ? labels.color : labels.size;
    stockMessage = `Choose an available ${label.toLowerCase()}${color ? " for " + color : ""}.`;
  } else if (ready && totalStock > 0 && selectedColorUnavailable) {
    stockMessage = `${color} is ${stockLabel.toLowerCase()}.`;
    if (alternative || sameSize) stockMessage += ` Choose another ${labels.color.toLowerCase()}.`;
  } else if (ready && !displayPrice && state.priceAvailable) {
    stockMessage = "No price is available for this selection.";
  }

  const quantityLimit = Math.min(
    MAX_PURCHASE_QUANTITY,
    state.stock,
  );
  const singleUnit = product.availabilityOptions?.length > 0 && quantityLimit <= 1 && quantity === "1";

  const wishlistButton = (
    <button
      type="button"
      className={showSupporting ? "button secondary full " + (saved ? "saved" : "") : "gd-purchase-heart"}
      aria-label={saved ? "Wishlisted" : "Save to wishlist"}
      title={saved ? "Remove from wishlist" : "Save to wishlist"}
      aria-pressed={saved}
      disabled={busy}
      style={touchTarget}
      onClick={() => toggleWishlist(product, color)}
    >
      <Heart filled={saved} />
      {showSupporting && (saved ? "Wishlisted" : "Save to wishlist")}
    </button>
  );

  return (
    <div
      className="product-options"
      aria-busy={busy}
    >
      <div className="detail-price">
        <BrandPrice detail product={product} size={size} color={color} price={displayPrice ? sellingPrice : null}>
        <strong>
          {displayPrice
            ? (showRange ? "From " : "") + money(sellingPrice)
            : "Price unavailable"}
        </strong>

        {displayPrice &&
          !amounts.length && product.offerUntil==null && discount > 0 &&
          originalPrice > sellingPrice && (
            <>
              <del>
                {product.variantPrices?.length ? "MRP" : "Original price"} {money(originalPrice)}
              </del>
              <span>{discount}% OFF</span>
              {!!product.variantPrices?.length && (
                <small>You save {money(originalPrice - sellingPrice)} against MRP.</small>
              )}
            </>
          )}
        </BrandPrice>
      </div>

      <p className="tax-note">
        Shipping and any eligible coupon savings
        are shown separately at checkout.
      </p>

      {showSupporting && benefits.length > 0 && (
        <details className="product-buying-benefits">
          <summary>Product highlights</summary>

          <ul>
            {benefits.map((benefit) => (
              <li key={benefit}>
                {benefit}
              </li>
            ))}
          </ul>
        </details>
      )}

      {colors.length > 0 && (
        <fieldset
          ref={colorField}
          disabled={busy}
          aria-describedby={!color ? `${errorId}-color` : undefined}
        >
          <legend>
            SELECT {labels.color.toUpperCase()}
            {color && <span> {color}</span>}
          </legend>

          {!color && (
            <p id={`${errorId}-color`} className="field-error">
              Choose a {labels.color.toLowerCase()} before buying.
            </p>
          )}

          <div className="option-list">
            {colors.map((option) => {
              const unavailable = !hasPricedStock(option);
              const status = unavailable && soldSizes(product, option).length === sizeCount
                ? "Out of stock"
                : "Unavailable";

              const chipColor =
                labels.color === "Colour"
                  ? swatchColor(option)
                  : null;

              return (
                <button
                  key={option}
                  type="button"
                  disabled={busy}
                  className={
                    "gd-color-choice" +
                    (
                      unavailable
                        ? " gd-color-unavailable"
                        : ""
                    )
                  }
                  aria-pressed={
                    String(color) === option
                  }
                  aria-label={
                    `${labels.color} ${option}` +
                    (
                      unavailable
                        ? `, ${status.toLowerCase()}`
                        : ""
                    )
                  }
                  style={touchTarget}
                  title={
                    unavailable
                      ? `${option} is ${status.toLowerCase()}`
                      : option
                  }
                  onClick={() =>
                    chooseColor(option)
                  }
                >
                  {chipColor && (
                    <span
                      className="gd-color-chip"
                      aria-hidden="true"
                      style={{
                        backgroundColor: chipColor,
                      }}
                    />
                  )}

                  <span>
                    {option}
                    {unavailable
                      ? ` · ${status}`
                      : ""}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {sizes.length > 0 && (
        <fieldset
          ref={sizeField}
          disabled={busy}
          aria-describedby={!size ? stockId : undefined}
        >
          <legend>
            SELECT {labels.size.toUpperCase()}
            {size && <span> {size}</span>}
          </legend>

          {showFitGuide && (
            <button
              className="text-link fit-guide-link"
              type="button"
              aria-haspopup="dialog"
              aria-expanded={guide}
              disabled={busy}
              style={touchTarget}
              onClick={() => setGuide(true)}
            >
              Size & fit guide
            </button>
          )}

          <div
            className={
              "option-list" +
              (
                labels.size === "Size"
                  ? " sizes"
                  : ""
              )
            }
          >
            {sizes.map((option) => {
              const unavailable = !selectable(option, color);
              const reason = sold.includes(option) ? "Out of stock" : "Unavailable";

              return (
                <button
                  key={option}
                  type="button"
                  disabled={busy || unavailable}
                  data-availability={unavailable ? reason : undefined}
                  aria-description={unavailable ? reason : undefined}
                  aria-pressed={
                    String(size) === option
                  }
                  aria-label={
                    `${labels.size} ${option}` +
                    (
                      unavailable
                        ? ", unavailable for this selection"
                        : ""
                    )
                  }
                  style={touchTarget}
                  title={
                    unavailable
                      ? `${option} · ${reason}`
                      : option
                  }
                  onClick={() =>
                    chooseSize(option)
                  }
                >
                  {option}
                  {unavailable && <small>{reason}</small>}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {(sizes.length > 0 || colors.length > 0) && (
        <p
          className="muted"
          aria-live="polite"
        >
          Your selection:{" "}
          {[
            colors.length &&
              `${labels.color}: ${
                color || "choose an option"
              }`,

            sizes.length &&
              `${labels.size}: ${
                size || "choose an option"
              }`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}

      <div className="quantity-line">
        {!singleUnit && <>
          <label htmlFor={quantityId}>
            Quantity
          </label>

          <input
            id={quantityId}
            type="number"
            min="1"
            max={Math.max(1, quantityLimit)}
            step="1"
            inputMode="numeric"
            style={touchTarget}
            disabled={busy || state.stock <= 0}
            aria-describedby={`${stockId} ${errorId}`}
            aria-invalid={
              state.stock > 0 && (!state.quantityValid || state.quantity > quantityLimit)
            }
            value={quantity}
            onChange={(event) =>
              changeSelection({
                quantity: event.target.value,
              })
            }
          />
        </>}

        <span
          id={stockId}
          className={state.canBuy ? "gd-option-stock" : undefined}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {stockMessage}
        </span>
      </div>

      {sameSize && (
        <button type="button" className="button secondary gd-alternate-option"
          disabled={busy}
          onClick={() => changeSelection({ color: sameSize.color, size: sameSize.size, quantity: "1" })}>
          Choose {sameSize.size} in {sameSize.color} · {money(sameSize.price)}
        </button>
      )}

      {alternative && (
        <button type="button" className="button secondary gd-alternate-option"
          disabled={busy} onClick={() => chooseColor(alternative.color)}>
          See available options in {alternative.color}
        </button>
      )}

      {!singleUnit && state.priceAvailable &&
        state.quantityValid &&
        state.quantity <= quantityLimit && (
          <p>
            <strong>
              Selected items total:
            </strong>{" "}

            {money(
              sellingPrice * state.quantity,
            )}

            <span className="muted">
              {" "}
              · Before shipping and coupon savings
            </span>
          </p>
        )}

      {showSupporting && <details className="product-purchase-trust">
        <summary>Delivery & return information</summary>
        {information.deliveryUnavailable ? (
          <p>
            Delivery is currently unavailable
            for this product.
          </p>
        ) : information.estimate ? (
          <p>
            <strong>
              Listed delivery estimate:
            </strong>{" "}

            {information.estimate}
          </p>
        ) : (
          <p>
            Confirm delivery timing for your
            location before buying.
          </p>
        )}

        <p>
          <strong>Returns:</strong>{" "}
          {information.returns}
        </p>

        <p className="muted">
          Availability applies to your exact selection.
          Checkout recalculates prices and checks stock
          before an order is confirmed.
        </p>
      </details>}

      <div ref={actionSlot} className="purchase-action-slot">
      <div className={`purchase-actions product-primary-actions${floatingActions && (!purchaseDisabled || busy) ? " is-floating" : ""}`}>
        {!showSupporting && wishlistButton}
        {added && !showSupporting && !busy ? (
          <Link className="button gd-view-bag" to="/cart">View Bag</Link>
        ) : (
          <button
            type="button"
            className="button"
            disabled={purchaseDisabled || added}
            aria-describedby={`${stockId} ${errorId}`}
            style={touchTarget}
            onClick={() => purchase("bag")}
          >
            {buttonLabel}
          </button>
        )}

        <button
          type="button"
          className="button secondary buy-now"
          disabled={purchaseDisabled}
          aria-describedby={`${stockId} ${errorId}`}
          style={touchTarget}
          onClick={() =>
            purchase("buy-now")
          }
        >
          {busy
            ? "Please wait…"
            : "Buy Now"}
        </button>
      </div>
      </div>

      <div id={errorId}>
        {error && (
          <p
            className="field-error"
            role="alert"
          >
            {error}
          </p>
        )}
      </div>

      {(catalogError || detailError) && (
        <button
          type="button"
          className="text-link"
          disabled={busy || loading}
          onClick={detailError ? () => publicRoute.load(detailPath, 1, true) : refreshProducts}
        >
          Retry product availability
        </button>
      )}

      {added && (
        <div
          className="purchase-feedback"
          role="status"
        >
          <span>✓ Added to your bag</span>

          <Link to="/cart">
            View bag &amp; checkout <ArrowRight className="premium-control-arrow" size={16} strokeWidth={1.7} aria-hidden="true" />
          </Link>
        </div>
      )}

      {showSupporting && wishlistButton}

      {showTryOn && !busy && (
        <div className="product-secondary-tool">
          <VirtualTryOnButton
            product={product}
            color={color}
            size={size}
            onSelectionChange={
              handleTryOnSelection
            }
          />
        </div>
      )}

      <button
        className="text-link watch-button"
        type="button"
        aria-pressed={watching}
        disabled={busy}
        style={touchTarget}
        onClick={() =>
          watchProduct(product)
        }
      >
        {watching
          ? "Watching this product ✓"
          : "Watch price & availability"}
      </button>

      {guide && showFitGuide && (
        <FitGuide
          product={product}
          color={color}
          onSelectSize={(next) => {
            chooseSize(next);
            setGuide(false);
          }}
          onClose={() => setGuide(false)}
        />
      )}
    </div>
  );
}

export default function ProductOptions({
  product,
  onAdded,
  onColorChange,
  onSizeChange,
  showSupporting = true,
}) {
  return (
    <ProductOptionsContent
      key={String(
        productReference(product),
      )}
      product={product}
      onAdded={onAdded}
      onColorChange={onColorChange}
      onSizeChange={onSizeChange}
      showSupporting={showSupporting}
    />
  );
}
