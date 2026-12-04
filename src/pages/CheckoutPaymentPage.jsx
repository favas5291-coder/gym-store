import useEditorRecovery from "../hooks/useEditorRecovery.jsx";
import FreeShippingProgress from "../components/FreeShippingProgress.jsx";
import { standardCodEnabled } from "../utils/standardCod.js";
import { ensureGuestAccess, guestAccess } from "../utils/guestCheckout.js";

import {
  pincodeForCheckout,
  savedPincode,
  savePincode,
  validPincode,
  clearPincode,
} from "../utils/deliveryPincode.js";

import {
  getCartItemKey,
  getKitGroup,
} from "../utils/cartUtils.js";

import {
  kitGroupSignature,
} from "../utils/kitCart.js";

import {
  useEffect,
  useRef,
  useState,
} from "react";

import {
  Link,
  useNavigate,
  useSearchParams,
} from "react-router-dom";

import { useAuth } from "../context/AuthContext.jsx";
import { useStore } from "../context/StoreContext.jsx";
import { useCatalog } from "../context/CatalogContext.jsx";
import { useShoppingTools } from "../context/ShoppingToolsContext.jsx";

import { selectedBag } from "../utils/commerce.js";
import { reviewCart } from "../utils/cartReview.js";
import { buyingInformation } from "../utils/productInformation.js";
import { resolveCoupon } from "../utils/orderCalculations.js";
import { money } from "../utils/productPricing.js";

import {
  EMPTY_ADDRESS,
  normalizeAddress,
  ownerKey,
  persistOrder,
} from "../utils/customerData.js";

import {
  makeId,
  readStorage,
  userKey,
  writeStorage,
} from "../utils/storage.js";

import {
  readSession,
  writeSession,
} from "../utils/shopperStorage.js";

import {
  checkoutAddress,
  checkoutAddressErrors,
  checkoutFingerprint,
  paymentAmounts,
  validateGateway,
  validateConfirmedOrder,
  orderIsComplete,
  subtractPurchasedItems,
} from "../utils/checkoutPayment.js";

import {
  analyticsVisitKey,
  commercePayload,
  trackOnce,
  trackEvent,
  trackPurchase,
} from "../utils/analytics.js";

import {
  getAddresses,
  createAddress,
} from "../services/addressApi.js";

import {
  createRazorpayPaymentOrder,
  createCodOrder,
  verifyRazorpayPayment,
  checkRazorpayPayment,
} from "../services/paymentApi.js";

import {
  getOrderById,
} from "../services/orderApi.js";

import {
  loadRazorpay,
  openRazorpayCheckout,
} from "../utils/razorpay.js";
import { setNativePaymentFlowActive } from "../native/payment.js";

import {
  getCheckoutQuote,
} from "../services/checkoutQuoteApi.js";

import {
  containsKit,
  checkoutSelectionRows,
  kitSelectionIssue,
  kitQuoteSignature,
  kitQuotePayable,
} from "../utils/kitPaymentReview.js";

import CheckoutKitReview from "../components/CheckoutKitReview.jsx";
import { ProductImage } from "../components/StorefrontShared.jsx";
import AddressForm from "../components/AddressForm.jsx";
import CouponBox from "../components/CouponBox.jsx";
import EmptyState from "../components/EmptyState.jsx";

import "../utils/CheckoutPage.css";

const text = (value) =>
  typeof value === "string" ? value : "";

function timedCheckoutStep(name, work) {
  const timing = globalThis.performance;
  const started = timing?.now?.();

  return Promise.resolve()
    .then(work)
    .finally(() => {
      if (!Number.isFinite(started)) {
        return;
      }

      try {
        const label =
          `gymdrobe:checkout:${name}`;

        if (
          timing.getEntriesByName(label).length >= 20
        ) {
          timing.clearMeasures(label);
        }

        timing.measure(label, {
          start: started,
          end: timing.now(),
        });
      } catch {
        // Timing support must never interrupt payment.
      }
    });
}

const checkoutAddressDrafts = new Map();
const ADDRESS_DRAFT_VERSION = 1;

function editableAddress(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return null;
  }

  const limits = {
    fullName: 100,
    email: 150,
    phone: 16,
    addressLine: 200,
    landmark: 150,
    city: 100,
    state: 100,
    pincode: 6,
    label: 30,
  };

  const result = {
    ...EMPTY_ADDRESS,
  };

  for (
    const [key, maximum] of
    Object.entries(limits)
  ) {
    const field =
      value[key] ??
      (
        key === "fullName"
          ? value.name
          : key === "addressLine"
            ? value.address
            : undefined
      );

    if (typeof field === "string") {
      result[key] = field
        .replace(
          /[\u0000-\u001f\u007f]/g,
          "",
        )
        .slice(0, maximum);
    }
  }

  return result;
}

function readAddressDraft(
  key,
  legacyKeys = [],
) {
  const candidates = [];
  const cached =
    checkoutAddressDrafts.get(key);

  if (cached) {
    candidates.push(cached);
  }

  for (const name of [
    "localStorage",
    "sessionStorage",
  ]) {
    try {
      const record = JSON.parse(
        globalThis[name].getItem(
          `${key}:draft-v2`,
        ) || "null",
      );

      const address =
        editableAddress(record?.address);

      if (
        record?.version ===
          ADDRESS_DRAFT_VERSION &&
        Number.isSafeInteger(record.savedAt) &&
        record.savedAt >= 0 &&
        record.savedAt <=
          Date.now() + 300000 &&
        address
      ) {
        candidates.push({
          ...record,
          address,
        });
      }
    } catch {
      // Try the other storage copy.
    }
  }

  if (candidates.length) {
    const newest = candidates.sort(
      (a, b) =>
        b.savedAt - a.savedAt,
    )[0];

    checkoutAddressDrafts.set(
      key,
      newest,
    );

    return newest.address;
  }

  for (
    const sourceKey of
    new Set([key, ...legacyKeys])
  ) {
    for (const name of [
      "localStorage",
      "sessionStorage",
    ]) {
      try {
        const value = JSON.parse(
          globalThis[name].getItem(
            sourceKey,
          ) || "null",
        );

        const address =
          editableAddress(value);

        if (
          address &&
          Object.entries(address).some(
            ([field, content]) =>
              field !== "label" &&
              content.trim(),
          )
        ) {
          return address;
        }
      } catch {
        // Do not overwrite malformed storage with an empty form.
      }
    }
  }

  return {
    ...EMPTY_ADDRESS,
  };
}

function removeLegacyAddress(key) {
  checkoutAddressDrafts.delete(key);
  let failure;
  for (const storageName of ["localStorage", "sessionStorage"]) {
    try {
      const storage = globalThis[storageName];
      storage.removeItem(key);
      storage.removeItem(key + ":draft-v2");
    } catch (error) {
      failure = error;
    }
  }
  if (failure) throw failure;
}

export default function CheckoutPage() {
  const auth = useAuth();
  const [params] = useSearchParams();

  const mode = [
    "buy-now",
    "selection",
  ].includes(params.get("mode"))
    ? params.get("mode")
    : "cart";

  const [guestGeneration, setGuestGeneration] = useState(0);
  useEffect(() => {
    if (auth.user) return;
    let previous = guestAccess()?.token;
    function changed() {
      const next = guestAccess()?.token;
      if (previous && previous !== next) setGuestGeneration(n => n + 1);
      previous = next;
    }
    window.addEventListener("gymdrobe-guest-access-changed", changed);
    return () => window.removeEventListener("gymdrobe-guest-access-changed", changed);
  }, [auth.user]);

  if (auth.loading) {
    return (
      <div
        className="page narrow"
        role="status"
      >
        Checking your account…
      </div>
    );
  }

  const identity = String(
    auth.user?.id ||
      auth.user?._id ||
      "guest",
  );

  return (
    <Checkout
      key={`${identity}:${mode}:${auth.token || ""}:${guestGeneration}`}
      auth={auth}
      mode={mode}
    />
  );
}

function Checkout({ auth, mode }) {
  const { user, token } = auth;

  const store = useStore();
  const catalog = useCatalog();
  const tools = useShoppingTools();
  const navigate = useNavigate();

  const optionsKey = userKey(
    "gymdrobe-checkout-options",
    user,
  );

  const addressKey = userKey(
    "gymdrobe-checkout-address",

    user
      ? {
          ...user,
          id: user.id || user._id,
        }
      : null,
  );

  const pendingKey = store.shoppingKey(
    `gymdrobe-payment-confirmation-${mode}`,
  );

  const activeKey = store.shoppingKey(
    "gymdrobe-active-checkout-v2",
  );

  const attemptKey = store.shoppingKey(
    `gymdrobe-checkout-attempt-${mode}`,
  );

  const [savedAttempt] = useState(
    () =>
      readSession(activeKey, null) ||
      readSession(pendingKey, null),
  );

  const [draft] = useState(
    () =>
      readStorage(optionsKey, {}) || {},
  );

  const [addressDraft] = useState(
    () =>
      readAddressDraft(
        addressKey,

        user && (user.id || user.email)
          ? [
              userKey(
                "gymdrobe-checkout-address",
                user,
              ),
            ]
          : [],
      ),
  );

  const [address, setAddress] = useState(
    () =>
      checkoutAddress({
        ...EMPTY_ADDRESS,

        ...normalizeAddress(addressDraft),

        email:
          user?.email ||
          addressDraft?.email ||
          "",

        fullName:
          addressDraft?.fullName ||
          user?.name ||
          "",

        phone:
          addressDraft?.phone ||
          user?.phone ||
          "",

        pincode: pincodeForCheckout(
          store.shoppingKey(
            "gymdrobe-delivery-pincode",
          ),
          addressDraft?.pincode,
        ),

        ...(
          savedAttempt?.payload
            ?.shippingAddress || {}
        ),
      }),
  );

  const [method, setMethod] = useState(
    savedAttempt?.payload
      ?.deliveryMethod === "express"
      ? "express"
      : "standard",
  );

  const [
    paymentMethod,
    setPaymentMethod,
  ] = useState(
    ["cod", "cod-partial"].includes(savedAttempt?.payload?.paymentMethod)
      ? savedAttempt.payload.paymentMethod
      : "razorpay",
  );

  const [giftMessage, setGiftMessage] =
    useState(
      text(
        savedAttempt?.payload
          ?.giftMessage ??
          draft.giftMessage,
      ).slice(0, 250),
    );

  const [orderNote, setOrderNote] =
    useState(
      text(
        savedAttempt?.payload
          ?.orderNote ??
          draft.orderNote,
      ).slice(0, 300),
    );

  const [saveAddress, setSaveAddress] =
    useState(Boolean(user));

  const [addresses, setAddresses] =
    useState([]);

  const [
    addressesLoading,
    setAddressesLoading,
  ] = useState(Boolean(user && token));

  const [
    addressesError,
    setAddressesError,
  ] = useState("");

  const [kitResult, setKitResult] =
    useState(null);

  const [quoteError, setQuoteError] =
    useState("");

  const [quoteLoading, setQuoteLoading] =
    useState(false);

  const [
    quoteRevision,
    setQuoteRevision,
  ] = useState(0);

  const quoteSubmit = useRef(null);
  const statusRequest = useRef(null);

  const [errors, setErrors] =
    useState({});

  const [error, setError] =
    useState("");

  const [addressNotice, setAddressNotice] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  const [paymentStage, setPaymentStage] =
    useState("");

  const [refreshing, setRefreshing] =
    useState(false);

  const [pending, setPending] =
    useState(savedAttempt);

  const pendingRef = useRef(pending);

  const current = useRef(null);

  current.current = {
    store,
    tools,
    addresses,
    address,
    saveAddress,
  };

  const mounted = useRef(false);
  const locked = useRef(false);
  const refreshLock = useRef(false);
  const finished = useRef(false);
  const addressTouched = useRef(false);
  const reviewed = useRef("");

  const formRef = useRef(null);

  const items =
    mode === "buy-now"
      ? store.buyNowItem
        ? [store.buyNowItem]
        : []
      : mode === "selection"
        ? selectedBag(
            store.cart,
            tools.checkoutKeys,
          )
        : store.cart;

  const ready =
    store.catalogReady &&
    !catalog.loading &&
    !catalog.error;

  const review = reviewCart(
    items,
    catalog.products,
    ready,
    {
      allowKitReview: true,
    },
  );

  const hasKits = containsKit(items);
  const savedCodMethod = pending?.payload?.paymentMethod;
  const offerStandardCod = savedCodMethod === "cod" || (standardCodEnabled && !hasKits);
  useEffect(() => {
    if (!pending && paymentMethod === "cod" && !offerStandardCod) setPaymentMethod("razorpay");
  }, [pending, paymentMethod, offerStandardCod]);

  const kitIssue = kitSelectionIssue(
    items,
    store.cart,
    mode,
  );

  let quoteSignature = "";

  try {
    if (
      !kitIssue &&
      review.canCheckout
    ) {
      quoteSignature = kitQuoteSignature(
        review.pricingRows,
        store.coupon,
        method,
        paymentMethod,
        address.pincode,
      );
    }
  } catch {
    // Cart review reports invalid selections.
  }

  const kitQuote =
    kitResult?.signature === quoteSignature
      ? kitResult.quote
      : null;

  const pricing = hasKits
    ? kitQuote?.shippingIsEstimate === false
      ? kitQuote.pricing
      : null
    : kitQuote?.deliveryReview?.ready
      ? kitQuote.pricing
      : null;

  const amounts = pricing
    ? paymentAmounts(
        pricing,
        paymentMethod,
        kitQuote.payment?.amountToPayNow,
      )
    : null;

  const loginPath =
    `/login?next=${encodeURIComponent(
      `/checkout?mode=${mode}`,
    )}`;

  const frozen =
    busy || Boolean(pending);

  const hasLegacyAddress = Object.entries(addressDraft || {}).some(([field, value]) => field !== "label" && Boolean(value));
  const deliveryRecovery = useEditorRecovery({
    user, token, entity: ["checkout-address"], value: address,
    guest: !user && (ready && review.canCheckout || Boolean(addressTouched.current || hasLegacyAddress || guestAccess())),
    autoResume: !user && !frozen,
    commitOnInput: true,
    dirty: !frozen && Boolean(addressTouched.current || hasLegacyAddress),
    restore(saved) {
      if (frozen) return;
      addressTouched.current = true;
      setAddress(checkoutAddress(saved));
    },
    onPersist() {
      // Migrate only this checkout owner's old plaintext address, after
      // encrypted IndexedDB confirms the replacement is durable.
      const keys = new Set([addressKey]);
      if (user && (user.id || user.email)) keys.add(userKey("gymdrobe-checkout-address", user));
      for (const key of keys) {
        try { removeLegacyAddress(key); } catch { /* Encrypted replacement is already durable. */ }
      }
    },
  });

  const canPay =
    !kitIssue &&
    (
      hasKits
        ? kitQuotePayable(kitQuote)
        : kitQuote?.deliveryReview?.ready ===
            true &&
          Date.parse(
            kitQuote.deliveryReview
              .validUntil,
          ) > Date.now()
    ) &&
    review.canCheckout &&
    review.rows.length <= 50 &&
    Number.isSafeInteger(amounts?.paise) &&
    (paymentMethod === "cod" ? amounts.due > 0 && kitQuote?.standardCodAvailable === true : amounts.paise >= 100) &&
    Number.isSafeInteger(
      Math.round(
        pricing?.finalTotal * 100,
      ),
    );

  const displayedPricing =
    pending?.pricing || pricing;

  const displayedAmounts =
    displayedPricing
      ? paymentAmounts(
          displayedPricing,

          pending?.payload
            ?.paymentMethod ||
            paymentMethod,
          pending ? pending.payload?.expectedAdvanceAmount : kitQuote?.payment?.amountToPayNow,
        )
      : null;

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;

      quoteSubmit.current?.abort();

      statusRequest.current
        ?.controller.abort();
    };
  }, []);

  useEffect(() => {
    if (
      !ready ||
      !review.canCheckout ||
      pending
    ) {
      return;
    }

    // Preparation creates no order or charge.
    if (!standardCodEnabled && paymentMethod !== "cod") {
      void timedCheckoutStep("razorpay_prepare", loadRazorpay).catch(() => {});
    }

    if (!token) {
      void timedCheckoutStep(
        "guest_prepare",
        ensureGuestAccess,
      ).catch(() => {});
    }
  }, [
    ready,
    review.canCheckout,
    paymentMethod,
    token,
    Boolean(pending),
  ]);

  useEffect(() => {
    if (
      !quoteSignature ||
      pending ||
      !/^[1-9]\d{5}$/.test(
        String(address.pincode).trim(),
      )
    ) {
      setQuoteLoading(false);
      return;
    }

    const controller =
      new AbortController();

    let cancelled = false;

    setQuoteLoading(true);
    setQuoteError("");
    setKitResult(null);

    const timer = setTimeout(() => {
      getCheckoutQuote(
        token,

        {
          items: review.pricingRows,

          coupon:
            resolveCoupon(
              store.coupon,
            )?.code || "",

          deliveryMethod: method,
          paymentMethod,

          pincode: String(
            address.pincode,
          ).trim(),
        },

        {
          signal: controller.signal,
        },
      )
        .then((quote) => {
          if (!cancelled) {
            setKitResult({
              signature: quoteSignature,
              quote,
            });
          }
        })
        .catch((failure) => {
          if (!cancelled) {
            setQuoteError(
              failure.message ||
                "Checkout prices could not be checked.",
            );
          }
        })
        .finally(() => {
          if (!cancelled) {
            setQuoteLoading(false);
          }
        });
    }, 350);

    return () => {
      cancelled = true;

      clearTimeout(timer);
      controller.abort();
    };
  }, [
    hasKits,
    quoteSignature,
    token,
    Boolean(pending),
    quoteRevision,
  ]);

  useEffect(() => {
    if (!kitQuote || pending) {
      return;
    }

    const remaining =
      Date.parse(
        kitQuote.shippingReview
          ?.validUntil ||
          kitQuote.deliveryReview
            ?.validUntil,
      ) - Date.now();

    if (
      !Number.isFinite(remaining)
    ) {
      return;
    }

    const timer = setTimeout(
      () => {
        setKitResult(null);

        setQuoteError(
          "The price and delivery review expired. Refresh before paying.",
        );
      },

      Math.max(
        0,
        Math.min(
          remaining,
          2147483647,
        ),
      ),
    );

    return () => clearTimeout(timer);
  }, [kitQuote, Boolean(pending)]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (
        !mounted.current ||
        pendingRef.current
      ) {
        return;
      }

      writeStorage(optionsKey, {
        deliveryMethod: method,
        giftMessage,
        orderNote,
      });
    }, 300);

    return () => clearTimeout(timer);
  }, [
    method,
    giftMessage,
    orderNote,
    optionsKey,
  ]);

  useEffect(() => {
    if (!user || !token) {
      return;
    }

    let cancelled = false;

    getAddresses(token)
      .then((rows) => {
        if (cancelled) {
          return;
        }

        const valid =
          Array.isArray(rows)
            ? rows
            : [];

        setAddresses(valid);

        const preferred =
          valid.find(
            (row) => row.isDefault,
          ) || valid[0];

        if (
          preferred &&
          !addressTouched.current &&
          !pendingRef.current &&
          !current.current.address
            .addressLine
        ) {
          setAddress(
            checkoutAddress({
              ...normalizeAddress(
                preferred,
              ),

              pincode:
                pincodeForCheckout(
                  store.shoppingKey(
                    "gymdrobe-delivery-pincode",
                  ),
                  preferred.pincode,
                ),
            }),
          );
        }
      })
      .catch((failure) => {
        if (!cancelled) {
          setAddressesError(
            failure.message ||
              "Saved addresses could not be loaded. Enter an address below.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAddressesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user, token]);

  useEffect(() => {
    function track() {
      if (
        !review.canCheckout ||
        !pricing
      ) {
        return;
      }

      trackOnce(
        `checkout:${analyticsVisitKey()}:${mode}`,
        "begin_checkout",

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
    mode,
    review.canCheckout,
    pricing?.totalAfterCoupon,
  ]);

  function remember(
    record,
    required = false,
  ) {
    const source =
      record?.payload?.source ||
      record?.mode ||
      pendingRef.current?.payload
        ?.source ||
      pendingRef.current?.mode ||
      mode;

    const value = record
      ? {
          ...record,
          mode: source,
        }
      : null;

    const savedActive = writeSession(
      activeKey,
      value,
    );

    const savedMode = writeSession(
      store.shoppingKey(
        `gymdrobe-payment-confirmation-${source}`,
      ),
      value,
    );

    const saved =
      savedActive && savedMode;

    if (required && !saved) {
      throw new Error(
        "Enable browser session storage before starting payment. No payment was started.",
      );
    }

    pendingRef.current = value;

    if (mounted.current) {
      setPending(value);
    }

    return saved;
  }

  function finishOrder(order, record) {
    if (
      !mounted.current ||
      finished.current
    ) {
      return;
    }

    const savedOrder =
      validateConfirmedOrder(
        order,
        record,
        user?.id || user?._id,
      );

    finished.current = true;

    trackPurchase(savedOrder);

    persistOrder({
      ...savedOrder,
      ownerKey: ownerKey(user),
    });

    writeStorage(
      userKey(
        "gymdrobe-last-order",
        user,
      ),
      savedOrder,
    );

    writeStorage(
      optionsKey,

      {
        deliveryMethod: "standard",
        giftMessage: "",
        orderNote: "",
      },
    );

    // Save completion before cart cleanup.
    const completionSaved = remember({
      ...record,
      phase: "complete",
      orderId: savedOrder.id,
    });

    const latest = current.current;

    if (
      completionSaved &&
      record.snapshot?.length &&
      record.phase !== "complete"
    ) {
      const purchaseMode =
        record.payload?.source ||
        record.mode ||
        mode;

      if (purchaseMode === "buy-now") {
        const bought =
          record.snapshot[0];

        const now =
          latest.store.buyNowItem;

        if (
          now &&
          getCartItemKey(now) ===
            getCartItemKey(bought) &&
          Number(now.quantity) ===
            Number(bought.quantity) &&
          Number(now.price) ===
            Number(bought.price)
        ) {
          latest.store.clearBuyNow();
        }
      } else if (
        latest.store.catalogReady
      ) {
        const quantities = (rows) =>
          JSON.stringify(
            rows
              .map((row) => [
                getCartItemKey(row),
                Number(row?.quantity),
              ])
              .sort(),
          );

        if (
          quantities(
            latest.store.cart,
          ) ===
          quantities(
            latest.store.latestCart(),
          )
        ) {
          const cleaned =
            subtractPurchasedItems(
              latest.store.cart,
              record.snapshot,
            );

          latest.store.setCart(cleaned);

          const purchasedKitIds =
            new Set(
              record.snapshot
                .map(
                  (row) =>
                    row.kitGroup?.id,
                )
                .filter(Boolean),
            );

          if (
            cleaned.some((row) =>
              purchasedKitIds.has(
                row.kitGroup?.id,
              ),
            )
          ) {
            latest.store.notify(
              "Order confirmed. Your kit changed during payment, so its updated selections remain in your bag. Review them before ordering again.",
              "warning",
            );
          }
        } else {
          latest.store.notify(
            "Order confirmed. Your bag changed during payment; review it before ordering again.",
            "warning",
          );
        }
      } else {
        latest.store.notify(
          "Order confirmed. Review your bag when products are available again.",
          "info",
        );
      }
    } else if (
      !record.snapshot?.length &&
      record.phase !== "complete"
    ) {
      latest.store.notify(
        "Order confirmed. Review your bag; this older checkout has no saved item snapshot.",
        "info",
      );
    }

    if (completionSaved) {
      writeSession(
        attemptKey,
        null,
      );

      writeSession(
        store.shoppingKey(
          `gymdrobe-checkout-attempt-${
            record.payload?.source ||
            record.mode ||
            mode
          }`,
        ),
        null,
      );

      remember(null);
    } else {
      latest.store.notify(
        "Order confirmed. Browser storage could not be updated; review your bag before ordering again.",
        "warning",
      );
    }

    if (
      user &&
      token &&
      record.saveAddress &&
      record.payload?.shippingAddress
    ) {
      const candidate =
        record.payload.shippingAddress;

      const same = (value) =>
        JSON.stringify(
          checkoutAddress(value),
        ) ===
        JSON.stringify(
          checkoutAddress(candidate),
        );

      if (
        !latest.addresses.some(same)
      ) {
        // Optional address saving must not delay confirmation.
        createAddress(
          token,
          candidate,
        ).catch(() => {
          latest.store.notify(
            "Order confirmed, but the address could not be saved.",
            "warning",
          );
        });
      }
    }

    latest.store.notify(
      savedOrder.payment.method === "cod" ? "Cash-on-delivery order confirmed." :
      savedOrder.payment.method ===
        "cod-partial" &&
      savedOrder.payment.status ===
        "partially-paid"
        ? "Advance received. Your order is confirmed."
        : "Payment completed. Your order is confirmed.",
      "success",
    );

    void deliveryRecovery.clear().catch(() => {});
    navigate(
      `/order-success?orderId=${encodeURIComponent(
        savedOrder.id,
      )}`,

      {
        replace: true,
      },
    );
  }

  function acceptOrder(order, record) {
    if (orderIsComplete(order)) {
      finishOrder(order, record);
      return true;
    }

    if (
      order?.status === "cancelled" ||
      [
        "refunded",
        "partially-refunded",
      ].includes(
        order?.payment?.status,
      )
    ) {
      const owner = String(
        order.user?.id ||
          order.user?._id ||
          "",
      );

      const id = String(
        order.orderNumber ||
          order.id,
      );

      if (
        (
          order.isGuestOrder === true
            ? record.guest !== true
            : owner !==
              String(
                user?.id ||
                  user?._id,
              )
        ) ||
        (
          record.orderId &&
          record.orderId !== id
        )
      ) {
        throw new Error(
          "The order reference could not be verified for this account.",
        );
      }

      remember({
        ...record,
        phase: "closed",
      });

      setError(
        "This order is cancelled or has a refund recorded. Check My orders before starting another checkout.",
      );

      return true;
    }

    return false;
  }

  function paymentStatus(record) {
    if (
      statusRequest.current &&
      statusRequest.current.orderId ===
        record.orderId
    ) {
      return statusRequest.current.promise;
    }

    const controller =
      new AbortController();

    const entry = {
      orderId: record.orderId,
      controller,
      promise: null,
    };

    entry.promise =
      timedCheckoutStep(
        "payment_status",

        async () => {
          let order =
            await getOrderById(
              token,
              record.orderId,

              {
                signal:
                  controller.signal,
              },
            );

          let result = null;

          if (
            !controller.signal.aborted &&
            order.status ===
              "payment-pending"
          ) {
            result =
              await checkRazorpayPayment(
                token,
                record.orderId,

                {
                  signal:
                    controller.signal,
                },
              );

            if (
              result.state === "verified" ||
              result.state === "review"
            ) {
              order =
                await getOrderById(
                  token,
                  record.orderId,

                  {
                    signal:
                      controller.signal,
                  },
                );
            }
          }

          return {
            order,
            result,
          };
        },
      ).finally(() => {
        if (
          statusRequest.current === entry
        ) {
          statusRequest.current = null;
        }
      });

    statusRequest.current = entry;

    return entry.promise;
  }

  useEffect(() => {
    if (
      !pending?.orderId ||
      (
        !token &&
        !guestAccess()
      ) ||
      finished.current ||
      pending.phase === "closed" ||
      pending.phase === "complete" ||
      pending.phase === "ready"
    ) {
      return;
    }

    let cancelled = false;
    let timer;
    let inFlight = false;

    async function poll() {
      if (
        inFlight ||
        cancelled ||
        finished.current
      ) {
        return;
      }

      clearTimeout(timer);

      if (
        locked.current ||
        document.visibilityState ===
          "hidden"
      ) {
        timer = setTimeout(
          poll,
          15000,
        );

        return;
      }

      inFlight = true;

      const record =
        pendingRef.current;

      try {
        if (record?.orderId) {
          const { order } =
            await paymentStatus(
              record,
            );

          if (
            !cancelled &&
            !locked.current &&
            mounted.current &&
            pendingRef.current ===
              record
          ) {
            acceptOrder(order, record);
          }
        }
      } catch {
        // Preserve the saved attempt and recovery controls.
      } finally {
        inFlight = false;
      }

      if (
        !cancelled &&
        !finished.current
      ) {
        timer = setTimeout(
          poll,
          15000,
        );
      }
    }

    void poll();

    const whenVisible = () => {
      if (
        document.visibilityState ===
        "visible"
      ) {
        void poll();
      }
    };

    window.addEventListener(
      "focus",
      whenVisible,
    );

    document.addEventListener(
      "visibilitychange",
      whenVisible,
    );

    return () => {
      cancelled = true;

      clearTimeout(timer);

      window.removeEventListener(
        "focus",
        whenVisible,
      );

      document.removeEventListener(
        "visibilitychange",
        whenVisible,
      );
    };
  }, [
    pending?.orderId,
    pending?.phase,
    token,
  ]);

  async function refresh() {
    if (
      refreshLock.current ||
      frozen
    ) {
      return;
    }

    refreshLock.current = true;
    setRefreshing(true);

    try {
      await catalog.refreshProducts();
    } catch (failure) {
      if (mounted.current) {
        setError(
          failure.message ||
            "Products could not be refreshed.",
        );
      }
    } finally {
      refreshLock.current = false;

      if (mounted.current) {
        setRefreshing(false);
      }
    }
  }

  function payloadFor(
    rows,
    latestPricing,
    quote = kitQuote,
  ) {
    const coupon =
      resolveCoupon(store.coupon);

    return {
      source: mode,
      paymentMethod,
      deliveryMethod: method,

      shippingAddress:
        checkoutAddress(address),

      giftMessage:
        giftMessage.trim(),

      orderNote:
        orderNote.trim(),

      items:
        checkoutSelectionRows(rows),

      ...(
        containsKit(rows)
          ? {
              expectedReviewKey:
                quote?.reviewKey,
            }
          : {}
      ),

      coupon:
        coupon &&
        latestPricing.subtotal >=
          coupon.minimum
          ? coupon.code
          : null,

      ...(paymentMethod === "cod-partial" && { expectedAdvanceAmount: quote?.payment?.amountToPayNow }),
      expectedTotal:
        latestPricing.finalTotal,
    };
  }

  async function pay(
    record,
    checkOnly = false,
    firstRequest = false,
  ) {
    if (
      locked.current ||
      !mounted.current ||
      !record?.payload ||
      record.phase === "closed" ||
      record.phase === "complete"
    ) {
      return;
    }

    locked.current = true;
    setNativePaymentFlowActive(true);

    setBusy(true);
    setError("");

    setPaymentStage(
      checkOnly
        ? "Checking payment status…"
        : "Preparing secure payment…",
    );

    try {
      await executePayment(
        record,
        checkOnly,
        firstRequest,
      );
    } finally {
      locked.current = false;
      setNativePaymentFlowActive(false);

      if (mounted.current) {
        setBusy(false);
        setPaymentStage("");
      }
    }
  }

  async function executePayment(
    record,
    checkOnly = false,
    firstRequest = false,
  ) {
    let active = record;
    let verificationStarted = false;

    try {
      const preparing = Promise.all([
        token
          ? Promise.resolve()
          : timedCheckoutStep(
              "guest_access",
              ensureGuestAccess,
            ),

        checkOnly || record.payload.paymentMethod === "cod"
          ? Promise.resolve()
          : timedCheckoutStep(
              "razorpay_load",
              loadRazorpay,
            ),
      ]);

      // Share a running recovery check before requesting another payment.
      const recovering =
        statusRequest.current &&
        statusRequest.current.orderId ===
          record.orderId
          ? statusRequest.current.promise
          : null;

      const [, status] =
        await Promise.all([
          preparing,
          recovering,
        ]);

      if (!mounted.current) {
        return;
      }

      if (
        status &&
        acceptOrder(
          status.order,
          record,
        )
      ) {
        return;
      }

      if (!mounted.current) {
        return;
      }

      if (firstRequest) {
        remember(record, true);
      }

      if (
        checkOnly &&
        record.orderId
      ) {
        setPaymentStage(
          "Checking payment status…",
        );

        const { order, result } =
          status ||
          (
            await paymentStatus(
              record,
            )
          );

        if (!mounted.current) {
          return;
        }

        if (
          !acceptOrder(
            order,
            record,
          )
        ) {
          if (
            result?.state === "pending" &&
            order.status ===
              "payment-pending" &&
            !order.payment?.verifiedAt
          ) {
            remember({
              ...record,
              phase: "ready",
            });
          }

          setError(
            result?.message ||
              "Payment is not confirmed. Check this saved order before paying again.",
          );
        }

        return;
      }

      setPaymentStage(
        "Preparing your order…",
      );

      const data =
        await timedCheckoutStep(
          "order_create",

          () =>
            record.payload.paymentMethod === "cod"
              ? createCodOrder(token, record.payload)
              : createRazorpayPaymentOrder(token, record.payload),
        );

      if (!mounted.current) {
        return;
      }

      if (
        data.order &&
        acceptOrder(
          data.order,
          record,
        )
      ) {
        return;
      }

      if (record.payload.paymentMethod === "cod") {
        throw new Error("The server did not confirm this COD order. Retry the saved order to check its status.");
      }
      validateGateway(data, record);

      active = {
        ...record,
        phase: "ready",

        orderId:
          data.orderNumber,

        gatewayId:
          data.razorpayOrderId,

        testMode:
          data.keyId.startsWith(
            "rzp_test_",
          ),
      };

      remember(active);

      if (checkOnly) {
        setError(
          "The server has not recorded a completed payment. Resume payment to continue this same order. If money was deducted, check My orders or contact support first.",
        );

        return;
      }

      remember({
        ...active,
        phase: "check",
      });

      setPaymentStage(
        "Complete payment in Razorpay…",
      );

      const response =
        await openRazorpayCheckout({
          key: data.keyId,

          order_id:
            data.razorpayOrderId,

          amount: data.amount,
          currency: data.currency,

          name: "GymDrobe",

          description:
            record.payload.paymentMethod ===
            "cod-partial"
              ? "COD advance"
              : "Order payment",

          prefill: {
            name:
              record.payload
                .shippingAddress.fullName,

            email:
              record.payload
                .shippingAddress.email,

            contact:
              record.payload
                .shippingAddress.phone,
          },

          notes: {
            gymdrobeOrderNumber:
              data.orderNumber,
          },

          retry: {
            enabled: true,
          },

          modal: {
            confirm_close: true,
          },
        });

      if (!mounted.current) {
        return;
      }

      verificationStarted = true;

      setPaymentStage(
        "Confirming your payment…",
      );

      if (
        response?.razorpay_order_id !==
          data.razorpayOrderId ||
        !/^pay_[A-Za-z0-9]+$/.test(
          response?.razorpay_payment_id ||
            "",
        ) ||
        !/^[a-f0-9]{64}$/i.test(
          response?.razorpay_signature ||
            "",
        )
      ) {
        throw new Error(
          "Payment confirmation was incomplete. Do not pay again; check this order.",
        );
      }

      active = {
        ...active,
        phase: "confirming",
      };

      remember(active);

      const verification = {
        checkoutToken:
          record.payload.checkoutToken,

        ...response,
      };

      let verified;

      try {
        verified =
          await timedCheckoutStep(
            "payment_verify",

            () =>
              verifyRazorpayPayment(
                token,
                verification,
              ),
          );
      } catch (failure) {
        if (!mounted.current) {
          return;
        }

        if (
          !failure.data
            ?.retryVerification
        ) {
          throw failure;
        }

        verified =
          await timedCheckoutStep(
            "payment_verify",

            () =>
              verifyRazorpayPayment(
                token,
                verification,
              ),
          );
      }

      if (!mounted.current) {
        return;
      }

      if (
        !acceptOrder(
          verified.order,
          active,
        )
      ) {
        throw new Error(
          "Payment confirmation is still pending. Do not pay again; check this order.",
        );
      }
    } catch (failure) {
      if (!mounted.current) {
        return;
      }

      const safeRejection =
        firstRequest &&
        !active.orderId &&
        !failure.data
          ?.verificationUncertain &&
        !failure.data?.paymentReceived &&
        (
          failure.status === 400 ||
          failure.status === 401 ||
          failure.status === 403 ||
          [
            "PAYMENT_NOT_CONFIGURED",
            "PRODUCT_UNAVAILABLE",
            "STOCK_UNAVAILABLE",
            "PRODUCT_PRICE_INVALID",
            "CHECKOUT_TOTAL_CHANGED",
            "CHECKOUT_REVIEW_CHANGED",
            "SHIPPING_SNAPSHOT_INVALID",
            "KIT_UNAVAILABLE",
            "KIT_VERSION_CHANGED",
          ].includes(failure.code)
        );

      if (safeRejection) {
        remember(null);
      } else if (
        pendingRef.current
      ) {
        remember({
          ...pendingRef.current,

          phase:
            verificationStarted ||
            active.phase === "confirming"
              ? "confirming"
              : "check",
        });
      }

      if (
        failure.data?.order &&
        acceptOrder(
          failure.data.order,

          pendingRef.current ||
            active,
        )
      ) {
        return;
      }

      const reference =
        failure.data?.errorReference;

      setError(
        `${
          failure.message ||
          "Payment could not be completed."
        }${
          reference
            ? ` Support reference: ${reference}.`
            : ""
        }`,
      );

      trackEvent(
        "checkout_payment_error",

        {
          payment_type:
            record.payload.paymentMethod,

          failure_stage:
            pendingRef.current
              ? "confirmation"
              : "checkout",
        },
      );
    }
  }

  async function submit(event) {
    event.preventDefault();

    if (
      locked.current ||
      pendingRef.current ||
      !mounted.current
    ) {
      return;
    }

    const clean =
      checkoutAddress(address);

    const validation =
      checkoutAddressErrors(clean);

    setErrors(validation);
    setError("");

    if (
      Object.keys(validation).length
    ) {
      setError(
        "Correct the highlighted delivery details.",
      );

      requestAnimationFrame(() => {
        formRef.current
          ?.querySelector(
            '[aria-invalid="true"]',
          )
          ?.focus();
      });

      return;
    }

    if (!canPay) {
      setError(
        kitIssue ||
          "Check the highlighted products, quantities, prices and delivery review before continuing.",
      );

      return;
    }

    const latestCatalog =
      catalog.getLatestProducts();

    const latestStore =
      current.current.store;

    const latestItems =
      mode === "buy-now"
        ? latestStore.buyNowItem
          ? [latestStore.buyNowItem]
          : []
        : mode === "selection"
          ? selectedBag(
              latestStore.latestCart(),
              current.current.tools
                .checkoutKeys,
            )
          : latestStore.latestCart();

    const fresh = reviewCart(
      latestItems,
      latestCatalog,

      latestStore.catalogReady &&
        Array.isArray(latestCatalog),

      {
        allowKitReview: true,
      },
    );

    let latestQuote = null;

    {
      if (
        !fresh.canCheckout ||
        kitSelectionIssue(
          latestItems,
          latestStore.latestCart(),
          mode,
        )
      ) {
        setError(
          "Your selection or availability changed. Review your bag before paying.",
        );

        return;
      }

      const signature =
        kitQuoteSignature(
          fresh.pricingRows,
          latestStore.coupon,
          method,
          paymentMethod,
          clean.pincode,
        );

      if (
        signature !== quoteSignature
      ) {
        setError(
          "Your bag changed. Refresh prices and delivery before paying.",
        );

        return;
      }

      locked.current = true;

      setBusy(true);

      setPaymentStage(
        "Checking prices & delivery…",
      );

      const controller =
        new AbortController();

      quoteSubmit.current =
        controller;

      try {
        [latestQuote] =
          await Promise.all([
            timedCheckoutStep(
              "fresh_quote",

              () =>
                getCheckoutQuote(
                  token,

                  {
                    items:
                      fresh.pricingRows,

                    coupon:
                      resolveCoupon(
                        latestStore.coupon,
                      )?.code || "",

                    deliveryMethod:
                      method,

                    paymentMethod,

                    pincode:
                      clean.pincode,
                  },

                  {
                    signal:
                      controller.signal,
                  },
                ),
            ),

            token
              ? Promise.resolve()
              : timedCheckoutStep(
                  "guest_access",
                  ensureGuestAccess,
                ),

            paymentMethod === "cod" ? Promise.resolve() : timedCheckoutStep(
              "razorpay_load",
              loadRazorpay,
            ),
          ]);

        if (!mounted.current) {
          return;
        }

        const currentStore =
          current.current.store;

        const currentCart =
          currentStore.latestCart();

        const currentItems =
          mode === "buy-now"
            ? currentStore.buyNowItem
              ? [
                  currentStore
                    .buyNowItem,
                ]
              : []
            : mode === "selection"
              ? selectedBag(
                  currentCart,
                  current.current.tools
                    .checkoutKeys,
                )
              : currentCart;

        const currentReview =
          reviewCart(
            currentItems,
            catalog.getLatestProducts(),
            currentStore.catalogReady,

            {
              allowKitReview: true,
            },
          );

        if (
          !currentReview.canCheckout ||
          kitSelectionIssue(
            currentItems,
            currentCart,
            mode,
          ) ||
          kitQuoteSignature(
            currentReview.pricingRows,
            currentStore.coupon,
            method,
            paymentMethod,
            clean.pincode,
          ) !== signature
        ) {
          setError(
            "Your bag changed during the pricing check. Review the current bag before paying.",
          );

          return;
        }

        const changed = hasKits
          ? !kitQuotePayable(
              latestQuote,
            ) ||
            !kitQuotePayable(
              kitQuote,
            ) ||
            latestQuote.reviewKey !==
              kitQuote.reviewKey
          : latestQuote.payment?.amountToPayNow !== kitQuote?.payment?.amountToPayNow ||
            (paymentMethod === "cod" && latestQuote.standardCodAvailable !== true) || latestQuote.deliveryReview
              ?.ready !== true ||
            JSON.stringify(
              latestQuote.pricing,
            ) !==
              JSON.stringify(
                kitQuote?.pricing,
              );

        if (changed) {
          setKitResult({
            signature,
            quote: latestQuote,
          });

          reviewed.current = "";

          setError(
            "Prices, availability or delivery terms changed. Review the updated details, then press Pay again.",
          );

          return;
        }

        const latestPricing =
          latestQuote.pricing;

        const latestPayload =
          payloadFor(
            fresh.pricingRows,
            latestPricing,
            latestQuote || kitQuote,
          );

        if (
          !fresh.canCheckout ||
          checkoutFingerprint(
            latestPayload,
            fresh.pricingRows,
          ) !==
            checkoutFingerprint(
              payloadFor(
                review.pricingRows,
                pricing,
              ),
              review.pricingRows,
            )
        ) {
          reviewed.current = "";

          setError(
            "Your bag, prices or availability changed. Review the bag and refresh products before paying.",
          );

          return;
        }

        const checkoutSignature =
          checkoutFingerprint(
            latestPayload,
            fresh.pricingRows,
          );



        const previousAttempt =
          readSession(
            attemptKey,
            null,
          );

        const checkoutToken =
          previousAttempt?.signature ===
          checkoutSignature
            ? previousAttempt
                .checkoutToken
            : makeId("checkout");

        if (
          !writeSession(
            attemptKey,

            {
              signature:
                checkoutSignature,

              checkoutToken,
            },
          )
        ) {
          setError(
            "Enable browser session storage before payment so interrupted payments can be recovered.",
          );

          return;
        }

        const record = {
          version: 3,
          guest: !user,
          phase: "starting",

          payload: {
            ...latestPayload,
            checkoutToken,
          },

          pricing: latestPricing,

          snapshot:
            fresh.pricingRows.map(
              (row) => ({
                id: row.id,
                quantity:
                  row.quantity,

                price: row.price,

                selectedSize:
                  row.selectedSize ??
                  null,

                selectedColor:
                  row.selectedColor ??
                  null,

                ...(
                  row.kitGroup
                    ? {
                        kitGroup:
                          checkoutSelectionRows(
                            [row],
                          )[0].kitGroup,
                      }
                    : {}
                ),
              }),
            ),

          saveAddress,
        };

        const eventKey =
          `${analyticsVisitKey()}:${checkoutSignature}`;

        trackOnce(
          `shipping:${eventKey}`,
          "add_shipping_info",

          {
            ...commercePayload(
              fresh.pricingRows,
              latestPricing
                .totalAfterCoupon,
            ),

            shipping_tier:
              method,
          },
        );

        trackOnce(
          `payment:${eventKey}`,
          "add_payment_info",

          {
            ...commercePayload(
              fresh.pricingRows,
              latestPricing
                .totalAfterCoupon,
            ),

            payment_type:
              paymentMethod,
          },
        );

        await executePayment(
          record,
          false,
          true,
        );
      } catch (failure) {
        if (mounted.current) {
          setError(
            failure.message ||
              "Checkout could not be checked. No payment was started.",
          );
        }
      } finally {
        controller.abort();

        quoteSubmit.current = null;

        locked.current = false;

        if (mounted.current) {
          setBusy(false);
          setPaymentStage("");
        }
      }
    }
  }

  async function editItem(
    row,
    nextQuantity,
  ) {
    if (
      frozen ||
      locked.current
    ) {
      return;
    }

    if (
      !Number.isSafeInteger(
        nextQuantity,
      ) ||
      nextQuantity < 0 ||
      nextQuantity >
        Math.max(
          0,
          row.maxQuantity,
        )
    ) {
      setError(
        "Choose an available quantity for this selection.",
      );

      return;
    }

    const original =
      items[row.index];

    const group =
      getKitGroup(original);

    setError("");

    try {
      if (mode === "buy-now") {
        if (nextQuantity === 0) {
          store.clearBuyNow();
        } else {
          store.buyNow(
            row.product || original,
            nextQuantity,
            row.selectedSize,
            row.selectedColor,
          );
        }
      } else if (!group) {
        if (nextQuantity === 0) {
          store.removeFromCart(
            row.key,
          );
        } else {
          store.updateQuantity(
            row.key,
            nextQuantity,
          );
        }
      } else {
        locked.current = true;

        setBusy(true);

        const cart =
          store.latestCart();

        const components =
          cart.filter(
            (item) =>
              getKitGroup(item)?.id ===
              group.id,
          );

        const selections =
          components.map((item) => ({
            slotKey:
              item.kitGroup.slotKey,

            included:
              getCartItemKey(item) !==
                row.key ||
              nextQuantity > 0,

            productId:
              String(item.id),

            selectedSize:
              item.selectedSize ??
              null,

            selectedColor:
              item.selectedColor ??
              null,

            quantity:
              getCartItemKey(item) ===
              row.key
                ? Math.max(
                    1,
                    nextQuantity,
                  )
                : item.quantity,
          }));

        if (
          !selections.some(
            (item) => item.included,
          )
        ) {
          store.removeKitFromCart(
            group.id,
          );
        } else {
          await store.saveFitnessKit({
            kitId:
              group.kitId,

            version:
              group.version,

            groupId:
              group.id,

            expectedGroupSignature:
              kitGroupSignature(
                cart,
                group.id,
              ),

            selections,
          });
        }
      }

      reviewed.current = "";
    } catch (failure) {
      setError(
        failure.message ||
          "Your selection could not be changed.",
      );
    } finally {
      locked.current = false;

      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  function changeAddress(value) {
    if (frozen) {
      return;
    }

    addressTouched.current = true;

    const next =
      editableAddress(value) || {
        ...EMPTY_ADDRESS,
      };

    const pinKey =
      store.shoppingKey(
        "gymdrobe-delivery-pincode",
      );

    if (
      validPincode(
        value?.pincode,
      ) &&
      savedPincode(pinKey) !==
        value.pincode
    ) {
      savePincode(
        pinKey,
        value.pincode,
      );
    }

    // Save immediately before refresh or navigation.
    setAddress(next);

    setErrors((previous) =>
      Object.fromEntries(
        Object.entries(previous).filter(
          ([key]) =>
            String(
              value?.[key] ?? "",
            ) ===
            String(
              address[key] ?? "",
            ),
        ),
      ),
    );

    setError("");
  }

  async function clearGuestAddress() {
    if (
      user ||
      frozen ||
      locked.current
    ) {
      return;
    }

    const blank = {
      ...EMPTY_ADDRESS,
    };

    addressTouched.current = false;
    const removed = deliveryRecovery.clear().then(() => {
      removeLegacyAddress(addressKey);
      setAddressNotice("Saved delivery details cleared.");
    }).catch(() => setAddressNotice("Your form is clear. The saved copy could not be removed. Retry after reconnecting."));

    clearPincode(
      store.shoppingKey(
        "gymdrobe-delivery-pincode",
      ),
    );

    setAddress(blank);
    setErrors({});
    setError("");
    await removed;


  }

  if (
    !items.length &&
    !pending
  ) {
    return (
      <EmptyState
        title="Your checkout is empty"
        to="/shop"
        label="Continue shopping"
      >
        Add products to your bag to continue.
      </EmptyState>
    );
  }

  return (
    <div className="page narrow checkout-page gd-checkout">
      <nav
        className="checkout-steps"
        aria-label="Purchase progress"
      >
        <Link
          to={
            mode === "buy-now"
              ? "/shop"
              : "/cart"
          }
        >
          {mode === "buy-now"
            ? "Choose product"
            : "Your bag"}
        </Link>

        <strong aria-current="step">
          Delivery & payment
        </strong>

        <span>Order confirmed</span>
      </nav>

      <div className="page-heading">
        <div>
          <h1>
            {pending
              ? "Check your payment"
              : "Complete your order"}
          </h1>

          <p className="muted">
            {review.itemCount} items ·{" "}

            {mode === "buy-now"
              ? "Buy now"
              : mode === "selection"
                ? "Selected items"
                : "Bag checkout"}
          </p>
        </div>
      </div>

      {!user && !pending && (
        <p className="notice">
          <strong>
            Guest checkout
          </strong>

          {" · "}

          No account required. Your private
          order access will be saved on
          this browser.{" "}

          <Link to={loginPath}>
            Sign in with Google instead
          </Link>
          .
        </p>
      )}

      {(error || pending) && (
        <section
          className="error-box"
          role="alert"
        >
          <p>
            {error ||
              "A checkout attempt is saved. Check its status before paying again."}
          </p>

          {pending && (
            <>
              <p>
                Order:{" "}
                {pending.orderId ||
                  "Waiting for the server reference"}
                . Keep this page open while
                payment is checked.
              </p>

              <p>
                <Link to="/orders">
                  My orders
                </Link>

                {" · "}

                <Link to="/help">
                  Contact support
                </Link>
              </p>

              <div className="purchase-actions">
                {pending.payload && pending.payload.paymentMethod !== "cod" &&
                  pending.phase !==
                    "closed" && (
                    <button
                      className="button secondary"
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        pay(
                          pendingRef.current,
                          true,
                        )
                      }
                    >
                      {busy
                        ? "Checking…"
                        : "Check payment status"}
                    </button>
                  )}

                {pending.payload &&
                  [
                    "ready",
                    "check",
                    "starting",
                  ].includes(
                    pending.phase,
                  ) && (
                    <button
                      className="button"
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        pay(
                          pendingRef.current,
                        )
                      }
                    >
                      {pending.payload.paymentMethod === "cod" ? "Retry saved COD order" : "Resume payment"}
                    </button>
                  )}

                {pending.phase ===
                  "closed" && (
                  <button
                    className="button secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const source =
                        pendingRef.current
                          ?.payload?.source ||
                        mode;

                      writeSession(
                        store.shoppingKey(
                          `gymdrobe-checkout-attempt-${source}`,
                        ),
                        null,
                      );

                      writeSession(
                        attemptKey,
                        null,
                      );

                      remember(null);
                      reviewed.current = "";
                      setError("");
                    }}
                  >
                    Review a new checkout
                  </button>
                )}
              </div>

              {pending.phase !==
                "closed" && (
                <p className="muted">
                  {pending.payload?.paymentMethod === "cod" ? "Retry checks the same checkout reference with the server." : <>Resume checks this saved
                  order with the server
                  before opening Razorpay
                  again. If money was
                  deducted, check payment
                  status first.</>}
                </p>
              )}
            </>
          )}
        </section>
      )}

      {pending?.testMode && (
        <p className="notice">
          Test payment mode: this checkout
          does not collect live payments.
        </p>
      )}

      {kitIssue && (
        <p
          role="alert"
          className="field-error"
        >
          {kitIssue}
        </p>
      )}

      {!pending &&
        !review.canCheckout && (
          <section
            className="notice"
            role="status"
          >
            <p>
              Checkout needs a current
              product and stock check.
              Review highlighted items below.
            </p>

            <button
              className="button secondary"
              type="button"
              disabled={
                refreshing || busy
              }
              onClick={refresh}
            >
              {refreshing
                ? "Checking products…"
                : "Refresh products"}
            </button>{" "}

            <Link to="/cart">
              Review bag
            </Link>
          </section>
        )}

      <div className="checkout-layout">
        <form
          id="checkout-form"
          className="checkout-form"
          ref={formRef}
          onSubmit={submit}
          noValidate
        >
          <fieldset
            className="panel gd-checkout-fields"
            disabled={frozen}
          >
            <legend>
              CONTACT & DELIVERY ADDRESS
            </legend>

            {addressesLoading && (
              <p role="status">
                Loading saved addresses…
              </p>
            )}

            {addressesError && (
              <p
                className="field-error"
                role="alert"
              >
                {addressesError}
              </p>
            )}

            {addresses.length > 0 && (
              <div className="saved-address-choices">
                <h3>
                  Use a saved address
                </h3>

                {addresses.map(
                  (value, index) => (
                    <button
                      key={
                        value.id ||
                        value._id ||
                        index
                      }
                      type="button"
                      className="saved-address-choice"
                      onClick={() =>
                        changeAddress(
                          normalizeAddress(
                            value,
                          ),
                        )
                      }
                    >
                      <strong>
                        {value.fullName ||
                          value.name}
                      </strong>

                      <span>
                        {value.addressLine}

                        {" · "}

                        {value.city}{" "}
                        {value.pincode}
                      </span>
                    </button>
                  ),
                )}
              </div>
            )}

            {!frozen && deliveryRecovery.notice}
            <AddressForm
              value={address}
              errors={errors}
              onChange={changeAddress}
            />

            {!user && (
              <div>
                <p
                  className="muted"
                  role="status"
                  aria-live="polite"
                >
                  {addressNotice ||
                    "Delivery details are saved in this browser as you type. You can edit or clear them below."}
                </p>

                <button
                  type="button"
                  className="text-link"
                  disabled={frozen}
                  onClick={clearGuestAddress}
                  style={{
                    minHeight: 44,
                  }}
                >
                  Clear saved delivery details
                </button>
              </div>
            )}

            {user && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={saveAddress}
                  onChange={(event) =>
                    setSaveAddress(
                      event.target.checked,
                    )
                  }
                />

                Save this address for next time
              </label>
            )}
          </fieldset>

          <fieldset
            className="panel gd-checkout-fields"
            disabled={frozen}
          >
            <legend>
              DELIVERY METHOD
            </legend>

            {[
              "standard",
              "express",
            ].map((value) => (
              <label
                className="check"
                key={value}
              >
                <input
                  type="radio"
                  name="delivery"
                  checked={
                    method === value
                  }
                  onChange={() =>
                    setMethod(value)
                  }
                />

                <span>
                  <strong>
                    {value === "standard"
                      ? "Standard delivery"
                      : "Express delivery"}
                  </strong>

                  {" · "}

                  {method === value &&
                  pricing
                    ? money(
                        pricing.shipping,
                      )
                    : "Checked for your pincode"}
                </span>
              </label>
            ))}

            <p className="muted">
              {hasKits
                ? "Kit charges depend on the measured packages, your pincode and payment method. Review the confirmed package breakdown below."
                : "Delivery charges and offers are checked for your pincode and items."}
            </p>
            {!hasKits && !pending && (
              <FreeShippingProgress
                quote={kitQuote}
                loading={quoteLoading}
                error={quoteError}
              />
            )}
            {!hasKits && !pending && (
              <section
                className="checkout-delivery-check"
                aria-label="Delivery availability"
              >
                <h2>
                  DELIVERY & PRICE CHECK
                </h2>

                {quoteLoading ? (
                  <p role="status">
                    Checking current prices,
                    stock and delivery settings…
                  </p>
                ) : quoteError ? (
                  <p
                    className="field-error"
                    role="alert"
                  >
                    {quoteError}
                  </p>
                ) : kitQuote?.deliveryReview
                    ?.ready ? (
                  <>
                    <p>
                      Prices checked for
                      pincode{" "}

                      <strong>
                        {
                          kitQuote
                            .deliveryReview
                            .pincode
                        }
                      </strong>
                      .
                    </p>

                    {kitQuote.deliveryReview
                      .estimatedDays && (
                      <p>
                        Recorded preparation and
                        delivery estimate:{" "}

                        {
                          kitQuote
                            .deliveryReview
                            .estimatedDays
                            .minimum
                        }
                        –
                        {
                          kitQuote
                            .deliveryReview
                            .estimatedDays
                            .maximum
                        }{" "}
                        days.
                      </p>
                    )}

                    <p className="muted">
                      {
                        kitQuote
                          .deliveryReview
                          .notice
                      }
                    </p>
                  </>
                ) : (
                  <p>
                    Enter your six-digit
                    delivery pincode to check
                    products and the final cost.
                  </p>
                )}

                <button
                  type="button"
                  className="text-link"
                  disabled={
                    frozen || quoteLoading
                  }
                  onClick={() =>
                    setQuoteRevision(
                      (value) => value + 1,
                    )
                  }
                >
                  Refresh prices & delivery
                </button>
              </section>
            )}
          </fieldset>

          <fieldset
            className="panel gd-checkout-fields"
            disabled={frozen}
          >
            <legend>
              PAYMENT METHOD
            </legend>

            <label className="check">
              <input
                type="radio"
                name="payment"
                checked={
                  paymentMethod ===
                  "razorpay"
                }
                onChange={() =>
                  setPaymentMethod(
                    "razorpay",
                  )
                }
              />

              <span>
                <strong>
                  Online payment
                </strong>

                <br />

                Pay in full through Razorpay.
              </span>
            </label>

            {offerStandardCod && <label className="check">
              <input type="radio" name="payment" checked={paymentMethod === "cod"}
                onChange={() => setPaymentMethod("cod")} />
              <span><strong>Cash on delivery</strong><br />
                ₹0 upfront for eligible products and pincodes.</span>
            </label>}
            {(!standardCodEnabled || !hasKits || savedCodMethod === "cod-partial") && <label className="check">
              <input type="radio" name="payment" checked={paymentMethod === "cod-partial"}
                onChange={() => setPaymentMethod("cod-partial")} />
              <span><strong>COD with an advance</strong><br />
                Review the advance and delivery balance before paying.</span>
            </label>}
            {standardCodEnabled && hasKits && !pending && <p className="muted">Kits currently require online payment.</p>}

            <p className="muted">
              Review{" "}

              <Link to="/help">
                cancellation, return and
                refund information
              </Link>{" "}

              before paying.
            </p>
          </fieldset>

          <details className="panel">
            <summary>
              Gift message & delivery
              instructions (optional)
            </summary>

            <div className="field">
              <label htmlFor="gift-message">
                Gift message
              </label>

              <textarea
                id="gift-message"
                maxLength={250}
                rows={3}
                value={giftMessage}
                disabled={frozen}
                onChange={(event) =>
                  setGiftMessage(
                    event.target.value,
                  )
                }
              />
            </div>

            <div className="field">
              <label htmlFor="order-note">
                Delivery instructions
              </label>

              <textarea
                id="order-note"
                maxLength={300}
                rows={2}
                value={orderNote}
                disabled={frozen}
                onChange={(event) =>
                  setOrderNote(
                    event.target.value,
                  )
                }
              />
            </div>
          </details>

          {(
            giftMessage.trim() ||
            orderNote.trim()
          ) && (
            <section className="panel">
              <h2>ORDER NOTES</h2>

              <p>{giftMessage}</p>
              <p>{orderNote}</p>
            </section>
          )}

          {hasKits && !pending && (
            <CheckoutKitReview
              quote={kitQuote}
              loading={quoteLoading}
              error={quoteError}
              disabled={
                frozen ||
                Boolean(kitIssue)
              }
              onRefresh={() =>
                setQuoteRevision(
                  (value) => value + 1,
                )
              }
            />
          )}

          <section className="panel">
            <h2>YOUR PRODUCTS</h2>

            {review.rows.map((row) => {
              const information =
                buyingInformation(
                  row.product || row,
                );

              const quotedItem =
                kitQuote?.items?.find(
                  (item) =>
                    String(
                      item.product,
                    ) ===
                      String(row.id) &&
                    (
                      item.selectedSize ??
                      null
                    ) ===
                      (
                        row.selectedSize ??
                        null
                      ) &&
                    (
                      item.selectedColor ??
                      null
                    ) ===
                      (
                        row.selectedColor ??
                        null
                      ) &&
                    (
                      item.kit?.groupId ||
                      ""
                    ) ===
                      (
                        row.kitGroup?.id ||
                        ""
                      ),
                );

              const linePrice =
                quotedItem?.price ??
                row.unitPrice;

              const variants = [
                [
                  row.labels.color,
                  row.selectedColor,
                ],
                [
                  row.labels.size,
                  row.selectedSize,
                ],
              ]
                .filter(
                  ([, value]) =>
                    value != null &&
                    value !== "",
                )
                .map(
                  ([label, value]) =>
                    `${label}: ${value}`,
                )
                .join(" · ");

              return (
                <article
                  className="gd-checkout-item"
                  key={`${row.key}:${row.index}`}
                >
                  <ProductImage
                    product={{
                      ...(row.product || row),

                      selectedColor:
                        row.selectedColor,
                    }}
                    className="gd-checkout-photo"
                  />

                  <div>
                    <h3>
                      {row.name ||
                        "Unavailable product"}
                    </h3>

                    <p className="muted">
                      {row.product?.brand ||
                        row.brand ||
                        "Brand not recorded"}
                    </p>

                    <p>{variants}</p>

                    {Number.isFinite(
                      linePrice,
                    ) && (
                      <p>
                        {money(linePrice)} each
                      </p>
                    )}

                    <p>
                      Quantity:{" "}

                      {row.quantityValid
                        ? row.quantity
                        : "Needs correction"}

                      {" · "}

                      {row.lineSafe
                        ? money(
                            linePrice *
                              row.quantity,
                          )
                        : "Price unavailable"}

                      {hasKits
                        ? " before kit and coupon savings"
                        : ""}
                    </p>

                    {!frozen && (
                      <div className="gd-checkout-quantity">
                        <label>
                          Quantity for{" "}
                          {row.name}

                          <select
                            value={
                              row.quantityValid
                                ? row.quantity
                                : ""
                            }
                            onChange={(event) =>
                              editItem(
                                row,

                                Number(
                                  event.target
                                    .value,
                                ),
                              )
                            }
                            disabled={
                              busy ||
                              row.maxQuantity <
                                1
                            }
                          >
                            {!row.quantityValid && (
                              <option value="">
                                Choose quantity
                              </option>
                            )}

                            {Array.from(
                              {
                                length:
                                  Math.min(
                                    99,

                                    Math.max(
                                      0,
                                      row.maxQuantity,
                                    ),
                                  ),
                              },

                              (_, index) =>
                                index + 1,
                            ).map((value) => (
                              <option
                                key={value}
                                value={value}
                              >
                                {value}
                              </option>
                            ))}
                          </select>
                        </label>

                        <button
                          className="text-link"
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            editItem(
                              row,
                              0,
                            )
                          }
                        >
                          Remove item
                        </button>
                      </div>
                    )}

                    {getKitGroup(
                      items[row.index],
                    ) && (
                      <p>
                        <strong>
                          {
                            items[row.index]
                              .kitGroup.name
                          }
                        </strong>

                        {" · "}

                        Kit savings are checked
                        again after edits.
                      </p>
                    )}

                    {row.message && (
                      <p
                        className="field-error"
                        role="alert"
                      >
                        {row.message}
                      </p>
                    )}

                    <details className="checkout-item-policy">
                    <summary>Delivery & returns</summary>
                    <p className="muted">
                      {information.transit ||
                        information.estimate ||
                        "Delivery estimate: confirm with support."}
                    </p>

                    <p className="muted">
                      {information.returns}
                    </p>

                    {information.returnDetails.map(
                      (detail) => (
                        <p
                          className="muted"
                          key={detail}
                        >
                          {detail}
                        </p>
                      ),
                    )}
                    </details>
                  </div>
                </article>
              );
            })}
          </section>
        </form>

        <aside className="checkout-summary">
          {!frozen && pricing && (
            <details className="panel gd-checkout-coupon">
              <summary>
                Have a coupon? (optional)
              </summary>

              <CouponBox
                subtotal={
                  pricing.subtotal
                }
              />
            </details>
          )}

          <section className="price-summary">
            <h2>ORDER SUMMARY</h2>

            {displayedPricing ? (
              <dl>
                <div>
                  <dt>
                    Items (discounts included)
                  </dt>

                  <dd>
                    {money(
                      displayedPricing.subtotal,
                    )}
                  </dd>
                </div>

                {displayedPricing
                  .kitDiscount > 0 && (
                  <div>
                    <dt>Kit savings</dt>

                    <dd>
                      −
                      {money(
                        displayedPricing
                          .kitDiscount,
                      )}
                    </dd>
                  </div>
                )}

                <div>
                  <dt>Coupon savings</dt>

                  <dd>
                    −
                    {money(
                      displayedPricing
                        .couponDiscount,
                    )}
                  </dd>
                </div>

                <div>
                  <dt>
                    {method === "express"
                      ? "Express"
                      : "Standard"}{" "}
                    delivery
                  </dt>

                  <dd>
                    {money(
                      displayedPricing.shipping,
                    )}
                  </dd>
                </div>

                <div className="total">
                  <dt>Total amount</dt>

                  <dd>
                    {money(
                      displayedPricing
                        .finalTotal,
                    )}
                  </dd>
                </div>

                <div>
                  <dt>Pay now</dt>

                  <dd>
                    {money(
                      displayedAmounts.now,
                    )}
                  </dd>
                </div>

                <div>
                  <dt>Pay on delivery</dt>

                  <dd>
                    {money(
                      displayedAmounts.due,
                    )}
                  </dd>
                </div>

                {review.productSavings > 0 &&
                  !pending && (
                    <div>
                      <dt>
                        Product savings
                        included above
                      </dt>

                      <dd>
                        {money(
                          review.productSavings,
                        )}
                      </dd>
                    </div>
                  )}
              </dl>
            ) : (
              <p role="status">
                {hasKits
                  ? "Confirm your delivery pincode, kit prices and package arrangements to see the payable total."
                  : "The total cannot be calculated until product prices and quantities are valid."}
              </p>
            )}

            <button
              className="button full gd-checkout-pay"
              type="submit"
              form="checkout-form"
              disabled={
                Boolean(pending) ||
                busy ||
                refreshing ||
                !canPay
              }
              aria-busy={busy}
              aria-label={
                busy
                  ? paymentStage ||
                    "Preparing secure payment"
                  : pending
                    ? "Payment attempt saved"
                    : undefined
              }
              style={{
                position: "relative",
              }}
            >
              <span
                aria-hidden={
                  busy ||
                  Boolean(pending)
                }
                style={{
                  visibility:
                    busy || pending
                      ? "hidden"
                      : "visible",
                }}
              >
                {displayedPricing
                  ? paymentMethod === "cod" ? "Place cash-on-delivery order" : `Pay ${money(
                      displayedAmounts?.now,
                    )} & Place Order`
                  : "Enter delivery pincode to check total"}
              </span>

              {(busy || pending) && (
                <span
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "inherit",
                  }}
                >
                  {busy
                    ? "Please wait…"
                    : "Payment attempt saved"}
                </span>
              )}
            </button>

            <p
              className="muted"
              role="status"
              aria-live="polite"
              style={{
                minHeight: 48,
              }}
            >
              {busy
                ? paymentStage ||
                  "Preparing secure payment…"
                : paymentMethod === "cod" ? "Your order number will appear after confirmation." : "You’ll receive your order number and tracking link after payment is verified."}
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
