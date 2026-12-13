import {useDeadline} from "./BrandPrice.jsx";
import ShoppingReminder from "./ShoppingReminder.jsx";
import {
  useEffect,

  useRef,
  useState,
} from "react";

import {
  Link,
  useNavigate,
} from "react-router-dom";

import { useAuth } from "../context/AuthContext.jsx";
import { useCatalog } from "../context/CatalogContext.jsx";
import { useStore } from "../context/StoreContext.jsx";

import BagVariantEditor from "./BagVariantEditor.jsx";

import {
  ProductImage,
  productPath,
} from "./StorefrontShared.jsx";

import CouponBox from "./CouponBox.jsx";
import CartShippingReview from "./CartShippingReview.jsx";
import CartAddons from "./CartAddons.jsx";

import {
  getCartItemKey,
  groupCartItems,
} from "../utils/cartUtils.js";

import { reviewCart } from "../utils/cartReview.js";

import {
  bagEditSignature,
} from "../utils/bagVariantEditing.js";

import {
  buyingInformation,
  productText,
} from "../utils/productInformation.js";

import {
  productReference,
  latestPurchaseProduct,
  purchaseOptions,
} from "../utils/productPurchase.js";

import {
  calculateOrderPricing,
} from "../utils/orderCalculations.js";

import {
  money,
} from "../utils/productPricing.js";

import {
  analyticsVisitKey,
  commercePayload,
  trackOnce,
} from "../utils/analytics.js";

import "./Cart.css";

export default function Cart() {
  const {
    loading: authLoading,
  } = useAuth();

  const {
    products,
    loading,
    error: catalogError,
    refreshProducts,
    getLatestProducts,
  } = useCatalog();

  const {
    cart,
    latestCart,
    updateQuantity,
    removeFromCart,
    removeKitFromCart,
    wishlist,
    toggleWishlist,
    coupon,
    catalogReady,
    notify,
    shoppingKey,
  } = useStore();

  const navigate = useNavigate();

  const [editingKey, setEditingKey] =
    useState(null);

  const [retrying, setRetrying] =
    useState(false);

  const [refreshMessage, setRefreshMessage] = useState("");

  const [actionError, setActionError] =
    useState(null);

  const [checkoutError, setCheckoutError] =
    useState("");

  const retryLock = useRef(false);
  const actionLock = useRef(false);
  const mounted = useRef(false);

  const shopper =
    shoppingKey("gymdrobe-cart");

  const shopperRef = useRef(shopper);

  shopperRef.current = shopper;

  const ready =
    catalogReady &&
    !loading &&
    !catalogError;

  const review=reviewCart(cart,products,ready);
  useDeadline(Math.min(...review.rows.map(r=>r.comparison?.until??Infinity)));
  const {
    rows,
    itemCount,
    totalsKnown,
  } = review;

  const groups = groupCartItems(rows);

  const hasKits = rows.some((item) =>
    Object.prototype.hasOwnProperty.call(
      item,
      "kitGroup",
    ),
  );

  const pricing = calculateOrderPricing({
    cart: review.pricingRows,
    coupon,
    deliveryMethod: "standard",
  });

  const editingItem = rows.find(
    (item) => item.key === editingKey,
  );

  const canCheckout =
    !authLoading &&
    (
      hasKits
        ? ready &&
          totalsKnown &&
          rows.length > 0
        : review.canCheckout
    );

  const savings =
    review.productSavings +
    pricing.couponDiscount;

  const analyticsKey = bagEditSignature(
    review.pricingRows,
  );

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    setEditingKey(null);
    setRefreshMessage("");
    setActionError(null);
    setCheckoutError("");
    setRetrying(false);
  }, [shopper]);

  useEffect(() => {
    if (
      !ready ||
      !totalsKnown ||
      !rows.length ||
      hasKits
    ) {
      return;
    }

    function track() {
      trackOnce(
        `bag:${analyticsVisitKey()}`,
        "view_cart",

        commercePayload(
          review.pricingRows,
          pricing.totalAfterCoupon,
        ),
      );
    }

    track();

    window.addEventListener(
      "gymdrobe-analytics-ready",
      track,
    );

    return () => {
      window.removeEventListener(
        "gymdrobe-analytics-ready",
        track,
      );
    };
  }, [
    ready,
    totalsKnown,
    analyticsKey,
    pricing.totalAfterCoupon,
    shopper,
    hasKits,
  ]);

  async function retryCatalog() {
    if (
      retryLock.current ||
      typeof refreshProducts !== "function"
    ) {
      return;
    }

    retryLock.current = true;

    const startedFor = shopper;

    setRetrying(true);
    setRefreshMessage("");
    setCheckoutError("");
    setActionError(null);

    try {
      const latest = await refreshProducts();
      if (!mounted.current || shopperRef.current !== startedFor) return;
      if (!latest.length) return;
      const updated = reviewCart(cart, latest, true);
      const changes = updated.rows.flatMap((row, index) => {
        const previous = rows[index];
        const details = [];
        if (row.unitPrice !== previous.unitPrice && row.unitPrice != null) {
          details.push(`now ${money(row.unitPrice)} each`);
        }
        if (row.maxQuantity !== previous.maxQuantity) {
          details.push(row.product?.availabilityOptions?.length ? (row.maxQuantity ? "limit one per selection" : "unavailable") : `${row.maxQuantity} available for this selection`);
        }
        return details.length ? [`${row.product?.name || previous.product?.name || "Item"}: ${details.join(", ")}.`] : [];
      });
      setRefreshMessage(changes.join(" ") || "Prices and stock are up to date.");
    } catch {
      if (
        mounted.current &&
        shopperRef.current === startedFor
      ) {
        notify(
          "Products could not be refreshed. Please try again.",
          "error",
        );
      }
    } finally {
      retryLock.current = false;

      if (
        mounted.current &&
        shopperRef.current === startedFor
      ) {
        setRetrying(false);
      }
    }
  }

  function freshBag() {
    if (authLoading) {
      throw new Error(
        "Checking your account. Please wait a moment.",
      );
    }

    if (!ready) {
      throw new Error(
        "Refresh products before changing options or checking out.",
      );
    }

    const catalogue =
      getLatestProducts();

    if (!Array.isArray(catalogue)) {
      throw new Error(
        "Product information is unavailable. Retry product loading.",
      );
    }

    const latest = latestCart();

    if (
      bagEditSignature(cart) !==
      bagEditSignature(latest)
    ) {
      throw new Error(
        "Your bag changed. Review the updated quantities and prices before continuing.",
      );
    }

    return {
      catalogue,
      latest,
    };
  }

  function changeQuantity(
    item,
    quantity,
  ) {
    if (actionLock.current) {
      return;
    }

    actionLock.current = true;

    setActionError(null);
    setCheckoutError("");

    try {
      const {
        catalogue,
        latest,
      } = freshBag();

      const changed = latest.map(
        (row) =>
          getCartItemKey(row) === item.key
            ? {
                ...row,
                quantity,
              }
            : row,
      );

      const checked = reviewCart(
        changed,
        catalogue,
        true,
      );

      const target = checked.rows.find(
        (row) => row.key === item.key,
      );

      if (!target?.available) {
        throw new Error(
          target?.message ||
            "This item is no longer in your bag.",
        );
      }

      if (
        updateQuantity(
          item.key,
          quantity,
        ) !== true ||
        !latestCart().some(
          (row) =>
            getCartItemKey(row) ===
              item.key &&
            Number(row.quantity) ===
              quantity,
        )
      ) {
        throw new Error(
          "The quantity could not be updated. Review your bag and retry.",
        );
      }
    } catch (error) {
      setActionError({
        key: item.key,

        message:
          error.message ||
          "Quantity could not be updated.",
      });
    } finally {
      actionLock.current = false;
    }
  }

  function isSaved(product) {
    const references = [
      product?.id,
      product?._id,
      product?.legacyId,
    ]
      .filter(
        (value) => value != null,
      )
      .map(String);

    return (
      Array.isArray(wishlist)
        ? wishlist
        : []
    ).some((entry) =>
      references.includes(
        String(
          typeof entry === "object"
            ? productReference(entry)
            : entry,
        ),
      ),
    );
  }

  function moveToWishlist(item) {
    if (actionLock.current) {
      return;
    }

    actionLock.current = true;

    setActionError(null);

    try {
      const {
        catalogue,
        latest,
      } = freshBag();

      if (
        !latest.some(
          (row) =>
            getCartItemKey(row) ===
            item.key,
        )
      ) {
        throw new Error(
          "This item is no longer in your bag.",
        );
      }

      const product =
        latestPurchaseProduct(
          catalogue,
          item,
        );

      if (
        !product ||
        product.isActive === false
      ) {
        throw new Error(
          "This product is no longer available to save.",
        );
      }

      if (
        !isSaved(product) &&
        toggleWishlist(product, item.selectedColor) !== true
      ) {
        throw new Error(
          "Wishlist saving could not be confirmed. This item stays in your bag.",
        );
      }

      if (
        removeFromCart(item.key) !== true
      ) {
        throw new Error(
          "The item is saved to your wishlist, but could not be removed from your bag. Please retry removal.",
        );
      }
    } catch (error) {
      setActionError({
        key: item.key,

        message:
          error.message ||
          "This item could not be moved.",
      });
    } finally {
      actionLock.current = false;
    }
  }

  function removeItem(item) {
    setActionError(null);
    setCheckoutError("");

    try {
      if (
        authLoading ||
        removeFromCart(item.key) !== true
      ) {
        throw new Error(
          "The item could not be removed. Check your account and retry.",
        );
      }

      if (editingKey === item.key) {
        setEditingKey(null);
      }
    } catch (error) {
      setActionError({
        key: item.key,

        message:
          error.message ||
          "Removal could not be completed.",
      });
    }
  }

  function removeKit(group) {
    setActionError(null);
    setCheckoutError("");

    try {
      if (
        authLoading ||
        typeof removeKitFromCart !==
          "function" ||
        removeKitFromCart(group.id) !== true
      ) {
        throw new Error(
          "The kit could not be removed. Check your account and retry.",
        );
      }
    } catch (error) {
      setActionError({
        key: `kit:${group.id}`,
        message: error.message,
      });
    }
  }

  function checkout() {
    setCheckoutError("");

    try {
      const {
        catalogue,
        latest,
      } = freshBag();

      if (
        latest.some((item) =>
          Object.prototype.hasOwnProperty.call(
            item,
            "kitGroup",
          ),
        )
      ) {
        navigate("/checkout");
        return;
      }

      const checked = reviewCart(
        latest,
        catalogue,
        true,
      );

      if (!checked.canCheckout) {
        throw new Error(
          checked.rows.find(
            (row) => !row.available,
          )?.message ||
            "Refresh products and check your bag quantities and prices before checkout.",
        );
      }

      if (
        !review.canCheckout ||
        bagEditSignature(
          review.pricingRows,
        ) !==
          bagEditSignature(
            checked.pricingRows,
          )
      ) {
        throw new Error(
          "Product prices or availability changed. Refresh products and review your bag before checkout.",
        );
      }

      navigate("/checkout");
    } catch (error) {
      setCheckoutError(
        error.message ||
          "Checkout could not be opened. Please retry.",
      );
    }
  }

  if (!rows.length) {
    return (
      <div className="page narrow cart-page">
        <div className="empty-state">
          <h1>
            {authLoading
              ? "Checking your bag…"
              : "Your bag is empty"}
          </h1>

          <p>
            {authLoading
              ? "Please wait while your account is checked."
              : "Find clothing, accessories and workout essentials for your next session."}
          </p>

          <Link
            className="button"
            to="/shop"
          >
            Shop GymDrobe
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page cart-page">
      <div className="page-heading">
        <div>
          <h1>Shopping bag</h1>

          <p
            className="muted"
            aria-live="polite"
          >
            {rows.every(
              (item) =>
                item.quantityValid,
            ) &&
            Number.isSafeInteger(itemCount)
              ? `${itemCount} ${
                  itemCount === 1
                    ? "item"
                    : "items"
                } in your bag`
              : "Check the quantities of items in your bag"}
          </p>
        </div>

        <Link
          className="text-link"
          to="/shop"
        >
          Continue shopping →
        </Link>
      </div>

      {catalogError && (
        <p
          className="field-error"
          role="alert"
        >
          Products could not be loaded. Your
          saved bag is shown below. Retry
          product loading before checkout.
        </p>
      )}

      <button
        type="button"
        className="text-link cart-refresh"
        disabled={loading || retrying}
        onClick={retryCatalog}
      >
        <span aria-live="polite">{loading || retrying
          ? "Checking prices & stock…"
          : "Refresh prices & stock"}</span>
      </button>

      {refreshMessage && <p role="status">{refreshMessage}</p>}

      <div className="cart-layout">
        <div className="cart-items">
          {groups.map((entry) => {
            if (entry.type === "kit") {
              return (
                <KitBagGroup
                  key={`kit:${entry.id}`}
                  group={entry}
                  ready={ready}
                  disabled={authLoading}
                  error={
                    actionError?.key ===
                    `kit:${entry.id}`
                      ? actionError.message
                      : ""
                  }
                  onRemove={() =>
                    removeKit(entry)
                  }
                  onEdit={() =>
                    navigate(
                      `/kits/${encodeURIComponent(
                        entry.kitId,
                      )}?group=${encodeURIComponent(
                        entry.id,
                      )}`,
                    )
                  }
                />
              );
            }

            const item = entry.item;

            const product = {
              ...(item.product || item),
              selectedPhoto: item.selectedPhoto,

              selectedColor:
                item.selectedColor,
            };

            const information =
              buyingInformation(product);

            const unavailable =
              ready &&
              (
                !item.product ||
                item.product.isActive === false
              );

            const variants = [
              item.selectedColor &&
                `${item.labels.color}: ${item.selectedColor}`,

              item.selectedSize &&
                `${item.labels.size}: ${item.selectedSize}`,
            ]
              .filter(Boolean)
              .join(" / ");

            const quantityOptions =
              Array.from(
                {
                  length: item.maxQuantity,
                },
                (_, index) => index + 1,
              );

            if (
              item.quantityValid &&
              !quantityOptions.includes(
                item.quantity,
              )
            ) {
              quantityOptions.push(
                item.quantity,
              );
            }

            const optionNames = [
              purchaseOptions(
                item.product?.sizes,
              ).length > 0 &&
                item.labels.size.toLowerCase(),

              purchaseOptions(
                item.product?.colors,
              ).length > 0 &&
                item.labels.color.toLowerCase(),
            ]
              .filter(Boolean)
              .join(" / ");

            const id =
              productReference(
                item.product,
              ) ||
              productReference(item);

            return (
              <article
                key={`${item.key}:${item.index}`}
                className="cart-row"
              >
                {id && !unavailable && (
                  <Link
                    to={productPath(id, item)}
                    className="cart-thumb"
                    aria-label={`View ${
                      product.name ||
                      "product"
                    }`}
                  >
                    <ProductImage
                      product={product}
                      eager={item.index === 0}
                      fetchPriority={item.index === 0 ? "high" : "auto"}
                      sizes="(max-width: 480px) 82px, 116px"
                    />
                  </Link>
                )}

                <div className="cart-copy">
                  <div className="cart-head">
                    <div>
                      {product.catalogueBrand && !product.brandNeedsReview && <p className="eyebrow">{product.catalogueBrand}</p>}
                      {id && !unavailable ? (
                        <Link
                          to={productPath(id, item)}
                        >
                          <h2>
                            {product.name ||
                              "Product"}
                          </h2>
                        </Link>
                      ) : (
                        <h2>
                          {product.name ||
                            "Product unavailable"}
                        </h2>
                      )}
                    </div>

                    <div className="cart-price">
                      <strong>
                        {item.lineSafe
                          ? money(
                              item.lineTotal,
                            )
                          : "Check price / quantity"}
                      </strong>

                      {item.lineSavings > 0 && (<>
                        {item.comparison && <small>Brand list price </small>}<del className="muted">
                          {money(
                            item.lineOriginal,
                          )}
                        </del></>
                      )}
                    </div>
                  </div>

                  <p className="muted">
                    {variants ||
                      "Standard option"}
                    {item.defaultPhoto && " · Default photo"}
                  </p>

                  {item.quantity > 1 && item.priceSafe && (
                    <p className="muted">{money(item.unitPrice)} each</p>
                  )}
                  {!ready && <p className="muted">Saved estimate</p>}

                  {item.lineSavings > 0 && (
                    <p className="positive">
                      {item.comparison?"Savings against brand list price":"Product savings"}{" "}
                      {money(
                        item.lineSavings,
                      )}
                    </p>
                  )}

                  {!hasKits && totalsKnown && <a className="text-link" href="#bag-delivery">Check delivery</a>}

                  {(loading || (ready && item.product)) && (
                    <details className="cart-returns">
                      <summary>
                        Return conditions
                      </summary>

                      <p>
                        {loading ? "Checking the current return conditions…" : information.returns}
                      </p>

                      {!loading && information.returnDetails.map(
                        (detail) => (
                          <p key={detail}>
                            {detail}
                          </p>
                        ),
                      )}
                    </details>
                  )}

                  <div className="cart-controls">
                    <label>
                      Qty{" "}

                      <select
                        aria-label={`Quantity for ${
                          product.name ||
                          "product"
                        }`}
                        aria-describedby={`bag-row-${item.index}`}
                        value={
                          item.quantity ?? ""
                        }
                        disabled={
                          !item.canAdjust ||
                          authLoading
                        }
                        onChange={(event) =>
                          changeQuantity(
                            item,
                            Number(
                              event.target.value,
                            ),
                          )
                        }
                      >
                        {!item.quantityValid && (
                          <option
                            value={
                              item.quantity ??
                              ""
                            }
                            disabled
                          >
                            Check quantity
                          </option>
                        )}

                        {quantityOptions.map(
                          (quantity) => (
                            <option
                              key={quantity}
                              value={quantity}
                              disabled={
                                quantity >
                                item.maxQuantity
                              }
                            >
                              {quantity}

                              {ready && quantity >
                              item.maxQuantity
                                ? " — unavailable"
                                : ""}
                            </option>
                          ),
                        )}
                      </select>
                    </label>

                    {item.hasOptions && (
                      <button
                        type="button"
                        className="text-link"
                        disabled={
                          !ready ||
                          authLoading ||
                          unavailable
                        }
                        onClick={() => {
                          setActionError(null);

                          setEditingKey(
                            item.key,
                          );
                        }}
                      >
                        Edit {optionNames}
                      </button>
                    )}

                    <button
                      type="button"
                      className="text-link"
                      disabled={
                        !ready ||
                        authLoading ||
                        unavailable
                      }
                      onClick={() =>
                        moveToWishlist(item)
                      }
                    >
                      {isSaved(product)
                        ? "Move to wishlist"
                        : "Move to wishlist"}
                    </button>

                    <button
                      type="button"
                      className="text-link danger"
                      disabled={authLoading}
                      onClick={() =>
                        removeItem(item)
                      }
                    >
                      Remove
                    </button>
                  </div>

                  <p
                    id={`bag-row-${item.index}`}
                    className={
                      item.message
                        ? "field-error"
                        : "muted"
                    }
                    aria-live="polite"
                  >
                    {item.message ||
                      (
                        product.availabilityOptions?.length && item.stock > 0
                          ? "Limit one per selection. Verified at checkout."
                          : item.stockRemaining <
                        item.stock
                          ? `Up to ${item.maxQuantity} for this option after other bag items sharing its stock.`
                          : item.maxQuantity <
                              item.stock
                            ? `Up to ${item.maxQuantity} units of this selection per order.`
                            : `${item.stock} available for this selection.`
                      )}
                  </p>

                  {actionError?.key ===
                    item.key && (
                    <p
                      className="field-error"
                      role="alert"
                    >
                      {actionError.message}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        <aside
          className="cart-summary"
          aria-label="Bag summary"
        >
          {hasKits ? (
            <section className="price-summary">
              <h2>
                Kit pricing needs confirmation
              </h2>

              {totalsKnown && (
                <dl>
                  <div>
                    <dt>
                      All items before kit
                      and coupon discounts
                    </dt>

                    <dd>
                      {money(
                        pricing.subtotal,
                      )}
                    </dd>
                  </div>
                </dl>
              )}

              {!totalsKnown && (
                <p>
                  Check the highlighted prices
                  and quantities.
                </p>
              )}

              <p className="notice">
                Kit discounts, coupons and
                delivery must be calculated
                together before payment. A
                final payable total is not
                available yet.
              </p>

              <p>
                Use Edit kit to change choices.
                Continue to review current
                server prices, package contents
                and shipping charges for your
                delivery pincode.
              </p>
            </section>
          ) : totalsKnown ? (
            <>
              <fieldset
                aria-label="Order coupons"
                disabled={
                  !ready || authLoading
                }
                style={{
                  border: 0,
                  padding: 0,
                  margin: 0,
                }}
              >
                <CouponBox
                  subtotal={
                    pricing.subtotal
                  }
                />
              </fieldset>

              <section className="price-summary">
                <h2>
                  Estimated order total
                </h2>

                <dl>
                  <div>
                    <dt>
                      Item reference total
                    </dt>

                    <dd>
                      {money(
                        review.originalTotal,
                      )}
                    </dd>
                  </div>

                  {review.productSavings > 0 && (
                    <div>
                      <dt>
                        Savings against reference prices
                      </dt>

                      <dd className="positive">
                        −
                        {money(
                          review.productSavings,
                        )}
                      </dd>
                    </div>
                  )}

                  <div>
                    <dt>Items subtotal</dt>

                    <dd>
                      {money(
                        pricing.subtotal,
                      )}
                    </dd>
                  </div>

                  {pricing.couponDiscount > 0 && (
                    <div>
                      <dt>
                        Coupon savings
                      </dt>

                      <dd className="positive">
                        −
                        {money(
                          pricing.couponDiscount,
                        )}
                      </dd>
                    </div>
                  )}
                </dl>

                {savings > 0 && (
                  <p className="positive">
                    Your savings:{" "}
                    {money(savings)}
                  </p>
                )}

                <CartShippingReview
                  key={shopper}
                  items={
                    review.pricingRows
                  }
                  coupon={coupon}
                  enabled={
                    ready &&
                    review.canCheckout &&
                    !authLoading
                  }
                  storageKey={shoppingKey(
                    "gymdrobe-delivery-pincode",
                  )}
                  expectedPricing={pricing}
                  onRefresh={retryCatalog}
                />

                {!review.canCheckout && (
                  <p className="muted">
                    Review the highlighted items
                    before using this estimate
                    to check out.
                  </p>
                )}
              </section>
            </>
          ) : (
            <p
              className="notice"
              role="status"
            >
              The total cannot be calculated
              until every item has a valid
              price and quantity. Correct the
              highlighted items or remove them.
            </p>
          )}

          <ShoppingReminder/>
          <button
            type="button"
            className="button full cart-checkout"
            disabled={!canCheckout}
            onClick={checkout}
          >
            {authLoading
              ? "Checking your account…"
              : !ready
                ? "Waiting for product check"
                : hasKits
                  ? "Checkout kit & review delivery"
                  : !review.canCheckout
                    ? "Check highlighted items"
                    : "Checkout"}
          </button>

          {checkoutError && (
            <p
              className="field-error"
              role="alert"
            >
              {checkoutError}
            </p>
          )}

          <Link
            className="text-link cart-continue"
            to="/shop"
          >
            Continue shopping
          </Link>
        </aside>

        <CartAddons key={shopper} />
      </div>

      {editingItem &&
        ready &&
        !authLoading && (
          <BagVariantEditor
            key={editingKey}
            item={editingItem}
            onClose={() =>
              setEditingKey(null)
            }
          />
        )}
    </div>
  );
}

function KitBagGroup({
  group,
  ready,
  disabled,
  error,
  onRemove,
  onEdit,
}) {
  const totalsKnown = group.items.every(
    (item) => item.lineSafe,
  );

  const subtotal = group.items.reduce(
    (total, item) =>
      total + (item.lineTotal || 0),
    0,
  );

  const reasons = [
    ...new Set([
      ...group.reviewReasons,

      ...group.items.flatMap((item) =>
        [
          item.state?.message,

          !item.priceSafe ||
          !item.lineSafe
            ? "A component has an unavailable price or invalid quantity."
            : "",

          ready && !item.priceCurrent
            ? "A component price changed. Review the latest kit estimate."
            : "",

          ready &&
          item.quantityValid &&
          item.quantity >
            item.stockRemaining
            ? "Components share stock with other bag items. Review kit quantities."
            : "",
        ].filter(Boolean),
      ),
    ]),
  ];

  return (
    <section
      className="cart-kit-group"
      aria-label={`${group.name} kit group`}
    >
      <div className="cart-kit-header">
        <div>
          <p className="eyebrow">
            FITNESS KIT · {group.level}
          </p>

          <h2>{group.name}</h2>

          <p className="muted">
            {group.items.length} selected{" "}
            {group.items.length === 1
              ? "component"
              : "components"}
          </p>
        </div>

        <div className="cart-controls">
          <button
            type="button"
            className="text-link"
            disabled={disabled}
            onClick={onEdit}
          >
            Edit kit
          </button>

          <button
            type="button"
            className="text-link danger"
            disabled={disabled}
            onClick={onRemove}
          >
            Remove whole kit
          </button>
        </div>
      </div>

      <div className="cart-kit-components">
        {group.items.map((item) => {
          const product = {
            ...(item.product || item),

            selectedColor:
              item.selectedColor,
          };

          const variants = [
            item.selectedColor &&
              `${item.labels.color}: ${item.selectedColor}`,

            item.selectedSize &&
              `${item.labels.size}: ${item.selectedSize}`,
          ]
            .filter(Boolean)
            .join(" / ");

          const id =
            productReference(
              item.product,
            ) ||
            productReference(item);

          return (
            <article
              className="cart-row"
              key={`${item.key}:${item.index}`}
            >
              <div className="cart-thumb">
                <ProductImage
                  sizes="(max-width: 480px) 82px, 116px"
                  product={product}
                />
              </div>

              <div className="cart-copy">
                <p className="eyebrow">
                  {productText(
                    product.brand,
                  ) ||
                    "Brand not recorded"}
                </p>

                {id &&
                (
                  !ready ||
                  item.product
                    ?.isActive !== false
                ) ? (
                  <Link
                    to={productPath(id, item)}
                  >
                    <h3>
                      {product.name ||
                        "Product"}
                    </h3>
                  </Link>
                ) : (
                  <h3>
                    {product.name ||
                      "Product unavailable"}
                  </h3>
                )}

                <p>
                  {variants ||
                    "Standard option"}
                </p>

                <p>
                  Quantity:{" "}
                  {item.quantityValid
                    ? item.quantity
                    : "Check quantity"}
                </p>

                <p>
                  {item.priceSafe
                    ? `${money(
                        item.unitPrice,
                      )} each`
                    : "Price unavailable"}

                  {!ready
                    ? " · Saved estimate"
                    : ""}
                </p>

                <strong>
                  {item.lineSafe
                    ? money(
                        item.lineTotal,
                      )
                    : "Check component total"}
                </strong>

                <small className="muted">
                  Before kit and coupon
                  discounts
                </small>
              </div>
            </article>
          );
        })}
      </div>

      <div className="cart-kit-footer">
        <p>
          <strong>
            Component subtotal:
          </strong>{" "}

          {totalsKnown &&
          Number.isSafeInteger(
            Math.round(subtotal * 100),
          )
            ? money(subtotal)
            : "Needs review"}{" "}

          · before kit and coupon discounts
        </p>

        <p className="notice">
          This kit is saved in your bag. Use
          Edit kit to change its contents.
          Checkout confirms current discounts,
          package contents and delivery charges
          before payment. No stock is reserved
          in your bag.
        </p>

        {reasons.length > 0 && (
          <div className="field-error">
            <p>Review this kit:</p>

            <ul>
              {reasons.map((reason) => (
                <li key={reason}>
                  {reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && (
          <p
            className="field-error"
            role="alert"
          >
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
