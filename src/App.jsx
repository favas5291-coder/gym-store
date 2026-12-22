import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";

import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from "react-router-dom";

import {
  analyticsVisitKey,
  commercePayload,
  trackOnce,
} from "./utils/analytics.js";

import { useAuth } from "./context/AuthContext.jsx";

import StoreProvider, {
  useStore,
} from "./context/StoreContext.jsx";

import CatalogProvider from "./context/CatalogContext.jsx";
import ShoppingToolsProvider from "./context/ShoppingToolsContext.jsx";

import Navbar, { Brand } from "./components/Navbar.jsx";
import Footer from "./components/Footer.jsx";
import Toast from "./components/Toast.jsx";
import EmptyState from "./components/EmptyState.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import StoreUtilityBar from "./components/StoreUtilityBar.jsx";
import PageLoading from "./components/PageLoading.jsx";
import AnalyticsController from "./components/AnalyticsController.jsx";
import SEOController from "./components/SEOController.jsx";

import Home from "./pages/Home.jsx";
import { STOREFRONT_COLLECTIONS } from "./utils/storefrontCollections.js";
import { installRoutePrefetch, readyShoppingPage } from "./utils/routePrefetch.js";
import { NativeShoppingNavigation, NativeCategoriesPage, NativeSearchPage } from "./native/NativeShopping.jsx";
import { isNativeApp } from "./native/platform.js";

// Avoid pulling native-only payment, app-link and push controllers into
// the regular website's initial JavaScript. Native apps load them on boot.
const NativeAppController = lazy(() => import("./native/NativeAppController.jsx"));
const OrderPushController = lazy(() => import("./native/OrderPushController.jsx"));

// A directly opened collection or product can finish evaluating before the app
// mounts. Use the resolved module immediately, including after a link prefetch.
function shoppingPage(name, loader) {
  const Deferred = lazy(loader);
  return function ShoppingPage() {
    const Page = readyShoppingPage(name) || Deferred;
    return <Page />;
  };
}

const GearGuide = lazy(() => import("./components/GearGuide.jsx"));
const PlayPage = lazy(() => import("./pages/PlayPage.jsx"));
const BrandStorePage = lazy(() => import("./pages/BrandStorePage.jsx"));
const PromotionPage = lazy(() => import("./pages/PromotionPage.jsx"));
const BrandsPage = lazy(() => import("./pages/BrandsPage.jsx"));
const Shop = shoppingPage("Shop", () => import("./pages/Shop.jsx"));
const InstallAppPage = lazy(() => import("./pages/InstallAppPage.jsx"));
const ReminderLink=lazy(()=>import("./pages/ReminderLink.jsx"));
const AdminShoppingReminders=lazy(()=>import("./pages/AdminShoppingReminders.jsx"));
const ProductPage = shoppingPage("ProductPage", () => import("./pages/ProductPage.jsx"));

const CartPage = lazy(
  () => import("./pages/CartPage.jsx"),
);

const WishlistPage = lazy(
  () => import("./pages/WishlistPage.jsx"),
);

const CheckoutPage = lazy(
  () => import("./pages/CheckoutPage.jsx"),
);

const LoginPage = lazy(
  () => import("./pages/LoginPage.jsx"),
);

const AccountPage = lazy(
  () => import("./pages/AccountPage.jsx"),
);

const AddressesPage = lazy(
  () => import("./pages/AddressesPage.jsx"),
);

const SecurityPage = lazy(
  () => import("./pages/SecurityPage.jsx"),
);

const OrderSuccessPage = lazy(
  () => import("./pages/OrderSuccessPage.jsx"),
);

const OrdersPage = lazy(
  () => import("./pages/OrdersPage.jsx"),
);

const OrderDetailsPage = lazy(
  () => import("./pages/OrderDetailsPage.jsx"),
);

const OrderTrackingPage = lazy(
  () => import("./pages/OrderTrackingPage.jsx"),
);

const ReceiptPage = lazy(
  () => import("./pages/ReceiptPage.jsx"),
);

const ReturnPage = lazy(
  () => import("./pages/ReturnPage.jsx"),
);

const ComparePage = lazy(
  () => import("./pages/ComparePage.jsx"),
);

const SavedPage = lazy(
  () => import("./pages/SavedPage.jsx"),
);

const NotificationsPage = lazy(
  () => import("./pages/NotificationsPage.jsx"),
);

const OffersPage = lazy(
  () => import("./pages/OffersPage.jsx"),
);

const HelpPage = lazy(
  () => import("./pages/HelpPage.jsx"),
);

const FitnessKitsPage = lazy(
  () => import("./pages/FitnessKitsPage.jsx"),
);

const ManualFulfilment = lazy(() => import("./pages/ManualFulfilment.jsx"));
const OperationsPage = lazy(() => import("./pages/OperationsPage.jsx"));
const AutomationPage = lazy(() => import("./pages/AutomationPage.jsx"));
const PricingAutomation = lazy(() => import("./pages/PricingAutomation.jsx"));
const InventorySync = lazy(() => import("./pages/InventorySync.jsx"));
const AutomaticBrandImporter = lazy(() => import("./pages/AutomaticBrandImporter.jsx"));
const AdminPromotions = lazy(() => import("./pages/AdminPromotions.jsx"));
const PromotionPartners = lazy(() => import("./pages/PromotionPartners.jsx"));
const PromotionPartnerAdmin = lazy(() => import("./pages/PromotionPartnerAdmin.jsx"));
const AdminBrandsPage = lazy(() => import("./components/AdminBrandLogos.jsx"));
const AdminDashboardPage = lazy(
  () => import("./pages/AdminDashboardPage.jsx"),
);

const AdminCustomersPage = lazy(
  () => import("./pages/AdminCustomersPage.jsx"),
);

const AdminSupportPage = lazy(
  () => import("./pages/AdminSupportPage.jsx"),
);

const AdminOrdersPage = lazy(
  () => import("./pages/AdminOrdersPage.jsx"),
);

const AdminProductsPage = lazy(
  () => import("./pages/AdminProductsPage.jsx"),
);

const AdminReturnsPage = lazy(
  () => import("./pages/AdminReturnsPage.jsx"),
);

const AdminSuppliersPage = lazy(
  () => import("./pages/AdminSuppliersPage.jsx"),
);

const SupplierPortalPage = lazy(() => import("./pages/SupplierPortalPage.jsx"));
const AdminSupplierOnboardingPage = lazy(() => import("./pages/AdminSupplierOnboardingPage.jsx"));
const supplierPortalEnabled = import.meta.env.VITE_SUPPLIER_PORTAL_ENABLED === "true";
const marketplaceEnabled = import.meta.env.VITE_MARKETPLACE_ENABLED === "true";
const MarketplaceSupplierPage = lazy(() => import("./pages/MarketplaceSupplierPage.jsx"));
const MarketplaceAdminPage = lazy(() => import("./pages/MarketplaceAdminPage.jsx"));

const AdminKitsPage = lazy(
  () => import("./pages/AdminKitsPage.jsx"),
);

const AdminPackingLocationsPage = lazy(
  () =>
    import("./pages/AdminPackingLocationsPage.jsx"),
);

const AdminShippingProfilesPage = lazy(
  () =>
    import("./pages/AdminShippingProfilesPage.jsx"),
);

const AdminPackagePlansPage = lazy(
  () =>
    import("./pages/AdminPackagePlansPage.jsx"),
);

const AdminKitPreviewPage = lazy(
  () => import("./pages/AdminKitPreviewPage.jsx"),
);

const AdminShippingSettingsPage = lazy(
  () =>
    import("./pages/AdminShippingSettingsPage.jsx"),
);

const AdminCartAddonSettingsPage = lazy(
  () =>
    import("./pages/AdminCartAddonSettingsPage.jsx"),
);

const StoreConsolePage = import.meta.env.DEV
  ? lazy(
      () => import("./pages/StoreConsolePage.jsx"),
    )
  : null;

function SessionError() {
  const {
    authError,
    retrySession,
  } = useAuth();

  return (
    <div className="page narrow">
      <h1>Unable to verify your account</h1>

      <p
        className="error-box"
        role="alert"
      >
        {authError}
      </p>

      <button
        type="button"
        className="button"
        onClick={retrySession}
      >
        Try again
      </button>
    </div>
  );
}

function AccountRequired({ children }) {
  const {
    user,
    loading,
    authError,
  } = useAuth();

  const location = useLocation();

  if (loading) {
    return <PageLoading />;
  }

  if (authError) {
    return <SessionError />;
  }

  if (!user) {
    return (
      <Navigate
        to={`/login?next=${encodeURIComponent(
          location.pathname + location.search,
        )}`}
        replace
      />
    );
  }

  return children;
}

function AdminRequired({ children }) {
  const {
    user,
    loading,
    authError,
  } = useAuth();

  const location = useLocation();

  if (loading) {
    return <PageLoading />;
  }

  if (authError) {
    return <SessionError />;
  }

  if (!user) {
    return (
      <Navigate
        to={`/login?next=${encodeURIComponent(
          location.pathname + location.search,
        )}`}
        replace
      />
    );
  }

  if (user.role !== "admin") {
    return (
      <Navigate
        to="/"
        replace
      />
    );
  }

  return children;
}

function LegacyLoginRedirect() {
  const { search } = useLocation();

  const next =
    new URLSearchParams(search).get("next");

  return (
    <Navigate
      to={
        next
          ? `/login?next=${encodeURIComponent(
              next,
            )}`
          : "/login"
      }
      replace
    />
  );
}

function ScrollToTop() {
  const { pathname, key } = useLocation();
  const navigation = useNavigationType();
  const positions = useRef(new Map());
  const previousPath = useRef(null);

  useLayoutEffect(() => {
    const state = window.history.state;
    const saved = positions.current.get(key) ?? state?.gymdrobeScrollY;
    // A new document already starts at its initial position. Forcing a scroll
    // during its first React layout effect can synchronously lay out the page.
    const freshDocument = previousPath.current === null && navigation === "POP" &&
      !Number.isFinite(saved) && !window.location.hash &&
      performance.getEntriesByType?.("navigation")[0]?.type === "navigate";
    const changingVariant = navigation === "REPLACE" && previousPath.current === pathname && pathname.startsWith("/product/");
    previousPath.current = pathname;
    const target = changingVariant ? window.scrollY : navigation === "POP" && Number.isFinite(saved) ? saved : 0;
    let waiting = target > 0;
    let observer;
    function restore() {
      window.scrollTo({ top: target, behavior: "instant" });
      if (Math.abs(window.scrollY - target) <= 1) stop();
    }
    function stop() { waiting = false; observer?.disconnect(); }
    function remember() {
      if (waiting) return;
      positions.current.set(key, window.scrollY);
      if (positions.current.size > 100) positions.current.delete(positions.current.keys().next().value);
    }
    function persist() {
      remember();
      if (!waiting) {
        try { window.history.replaceState({ ...window.history.state, gymdrobeScrollY: window.scrollY }, ""); }
        catch { /* The in-memory history still works in restricted browsers. */ }
      }
    }
    if (waiting && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(restore);
      observer.observe(document.body);
    }
    if (!freshDocument) restore();
    const timeout = setTimeout(stop, 6000);
    window.addEventListener("scroll", remember, { passive: true });
    window.addEventListener("pagehide", persist);
    document.addEventListener("click", persist, true);
    for (const event of ["wheel", "touchstart", "keydown"]) window.addEventListener(event, stop, { passive: true });
    return () => {
      clearTimeout(timeout);
      stop();
      window.removeEventListener("scroll", remember);
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("click", persist, true);
      for (const event of ["wheel", "touchstart", "keydown"]) window.removeEventListener(event, stop);
    };
  }, [key, pathname, navigation]);

  return null;
}

function CheckoutHeader() {
  return (
    <header aria-label="GymDrobe checkout" className="premium-checkout-header">
      <div>
        <Link to="/" aria-label="GymDrobe home"><Brand /></Link>
        <Link className="checkout-back" to="/cart">
          <span aria-hidden="true">←</span>
          Back to bag
        </Link>
      </div>
    </header>
  );
}

function Layout() {
  useEffect(() => installRoutePrefetch(), []);
  const {
    cart,
    wishlist,
    toast,
    closeToast,
  } = useStore();

  const { user } = useAuth();

  const location = useLocation();

  const accountKey =
    user?.id ||
    user?._id ||
    "guest";

  const analyticsCartKey = JSON.stringify(
    cart.map((item) => [
      item.id,
      item.quantity,
      item.price,
    ]),
  );

  useEffect(() => {
    const path =
      location.pathname.replace(
        /\/+$/,
        "",
      ) || "/";

    if (
      path !== "/cart" ||
      !cart.length
    ) {
      return;
    }

    const track = () =>
      trackOnce(
        `cart:${analyticsVisitKey()}`,
        "view_cart",
        commercePayload(cart),
      );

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
    location.pathname,
    analyticsCartKey,
  ]);

  const currentPath =
    location.pathname.replace(
      /\/+$/,
      "",
    ) || "/";

  const isCheckout =
    currentPath === "/checkout";

  const isRecovery =
    currentPath === "/forgot-password" ||
    currentPath === "/reset-password";

  const internal = currentPath.startsWith("/admin") || currentPath.startsWith("/supplier") || currentPath.startsWith("/dev");

  return (
    <div className={internal ? "internal-workspace" : `premium-storefront${currentPath === "/" ? " storefront-home" : ""}${isCheckout ? " storefront-checkout" : ""}`}>
      <a
        className="skip-link"
        href="#main-content"
      >
        Skip to content
      </a>

      <ScrollToTop />
      <SEOController />

      {isCheckout ? (
        <CheckoutHeader />
      ) : (
        <>
          <Navbar
            storefront={!internal}
            cartCount={cart.reduce(
              (total, item) =>
                total +
                Number(item.quantity || 0),
              0,
            )}
            wishlistCount={
              wishlist.length
            }
          />

          {internal && <StoreUtilityBar />}

          {internal && user?.role === "admin" && (
            <details className="admin-shortcuts" open={!["/admin/operations", "/admin/automation", "/admin/manual-fulfilment"].includes(currentPath)}>
            <summary>Admin tools</summary>
            <nav
              aria-label="Admin quick access"
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "20px",
                padding: "12px 20px",
                background: "#f3f4f6",
              }}
            >
              <Link
                className="text-link"
                to="/admin"
              >
                Admin dashboard
              </Link>

              <Link
                className="text-link"
                to="/admin/customers"
              >
                Customers
              </Link>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "0 16px", alignItems: "center" }}>
                <Link
                  className="text-link"
                  to={marketplaceEnabled ? "/admin/marketplace" : "/admin/suppliers"}
                >
                  Suppliers
                </Link>

                <Link
                  className="text-link"
                  to="/admin/automatic-brand-importer"
                  aria-current={currentPath === "/admin/automatic-brand-importer" ? "page" : undefined}
                >
                  AI Brand Importer
                </Link>

                <Link
                  className="text-link"
                  to="/admin/kits"
                >
                  Fitness Kits
                </Link>
              </div>

              <Link className="text-link" to="/admin/operations">Operations</Link>
              <Link className="text-link" to="/admin/automation">Automation</Link>
              <Link className="text-link" to="/admin/marketing/brand-promotions">Brand promotions</Link>
              <Link className="text-link" to="/admin/manual-fulfilment">Manual fulfilment</Link>
              <Link
                className="text-link"
                to="/admin/kits/preview"
              >
                Kit price preview
              </Link>

              <Link
                className="text-link"
                to="/admin/packing-locations"
              >
                Packing locations
              </Link>

              <Link
                className="text-link"
                to="/admin/shipping-profiles"
              >
                Shipping profiles
              </Link>

              <Link
                className="text-link"
                to="/admin/shipping-settings"
              >
                Free shipping offer
              </Link>

              <Link
                className="text-link"
                to="/admin/cart-addons"
              >
                Cart add-ons
              </Link>

              <Link
                className="text-link"
                to="/admin/package-plans"
              >
                Package plans
              </Link>
            </nav>
            </details>
          )}
        </>
      )}

      <main
        id="main-content"
        data-shopping-bag={currentPath === "/cart" || undefined}
        className={currentPath.startsWith("/product/") ? "gd-storefront product-detail-main" : "gd-storefront"}
        tabIndex={-1}
      >
        <ErrorBoundary
          key={location.pathname}
        >
          <Suspense
            fallback={<PageLoading compactLabel={{ "/cart": "Loading your bag", "/login": "Loading sign-in" }[currentPath]} />}
          >
            <Routes>
              <Route path="/shopping-reminder" element={<ReminderLink/>}/>
              <Route path="/find-gear" element={<GearGuide />} />
              <Route path="/play" element={<PlayPage />} />
              <Route path="/categories" element={<NativeCategoriesPage />} />
              <Route path="/search" element={<NativeSearchPage />} />
              <Route
                path="/"
                element={<Home />}
              />

              {[
                ["/install", InstallAppPage],
                ["/shop", Shop],
                ["/brands", BrandsPage],
                ["/brands/store/:brand", BrandStorePage],
                ["/promotions/:id", PromotionPage],
                ...Object.keys(STOREFRONT_COLLECTIONS).map(path => [path, Shop]),
                ["/categories", NativeCategoriesPage],
                ["/search", NativeSearchPage],
                [
                  "/product/:id",
                  ProductPage,
                ],
                [
                  "/kits",
                  FitnessKitsPage,
                ],
                [
                  "/kits/:kitId",
                  FitnessKitsPage,
                ],
                [
                  "/cart",
                  CartPage,
                ],
                [
                  "/wishlist",
                  WishlistPage,
                ],
                [
                  "/login",
                  LoginPage,
                ],
                [
                  "/compare",
                  ComparePage,
                ],
                [
                  "/saved",
                  SavedPage,
                ],
                [
                  "/notifications",
                  NotificationsPage,
                ],
                [
                  "/offers",
                  OffersPage,
                ],
                [
                  "/order-success",
                  OrderSuccessPage,
                ],
                [
                  "/orders",
                  OrdersPage,
                ],
                [
                  "/orders/:orderId",
                  OrderDetailsPage,
                ],
                [
                  "/orders/:orderId/track",
                  OrderTrackingPage,
                ],
                [
                  "/orders/:orderId/receipt",
                  ReceiptPage,
                ],
              ].map(([path, Page]) => (
                <Route
                  key={path}
                  path={path}
                  element={<Page />}
                />
              ))}

              <Route
                path="/checkout"
                element={
                  <CheckoutPage
                    key={accountKey}
                  />
                }
              />

              <Route
                path="/help"
                element={
                  <HelpPage
                    key={accountKey}
                  />
                }
              />

              <Route
                path="/orders/:orderId/return"
                element={
                  <ReturnPage
                    key={accountKey}
                  />
                }
              />

              {[
                "/signup",
                "/forgot-password",
                "/reset-password",
              ].map((path) => (
                <Route
                  key={path}
                  path={path}
                  element={
                    <LegacyLoginRedirect />
                  }
                />
              ))}

              {marketplaceEnabled && <Route path="/supplier/*" element={<MarketplaceSupplierPage key={accountKey} />} />}

              {[
                ...(supplierPortalEnabled && !marketplaceEnabled ? [["/supplier", SupplierPortalPage]] : []),
                [
                  "/account",
                  AccountPage,
                ],
                ["/account/partnerships", PromotionPartners],
                [
                  "/account/security",
                  SecurityPage,
                ],
                [
                  "/addresses",
                  AddressesPage,
                ],
              ].map(([path, Page]) => (
                <Route
                  key={path}
                  path={path}
                  element={
                    <AccountRequired>
                      <Page
                        key={accountKey}
                      />
                    </AccountRequired>
                  }
                />
              ))}

              {[
                ["/admin/marketing/brand-promotions", AdminPromotions],
                ["/admin/marketing/partnerships", PromotionPartnerAdmin],
                ["/admin/brands", AdminBrandsPage],
                ["/admin/manual-fulfilment", ManualFulfilment],
                ["/admin/operations", OperationsPage],
                ["/admin/automation", AutomationPage],
                ["/admin/brands/inventory", InventorySync],
                ["/admin/brands/pricing", PricingAutomation],
                ["/admin/automatic-brand-importer", AutomaticBrandImporter],
                ["/admin/shopping-reminders",AdminShoppingReminders],
                ...(supplierPortalEnabled ? [["/admin/supplier-onboarding", AdminSupplierOnboardingPage]] : []),
                ...(marketplaceEnabled ? [["/admin/marketplace/*", MarketplaceAdminPage]] : []),
                [
                  "/admin",
                  AdminDashboardPage,
                ],
                [
                  "/admin/customers",
                  AdminCustomersPage,
                ],
                [
                  "/admin/support",
                  AdminSupportPage,
                ],
                [
                  "/admin/orders",
                  AdminOrdersPage,
                ],
                [
                  "/admin/products",
                  AdminProductsPage,
                ],
                [
                  "/admin/returns",
                  AdminReturnsPage,
                ],
                [
                  "/admin/suppliers",
                  AdminSuppliersPage,
                ],
                [
                  "/admin/kits",
                  AdminKitsPage,
                ],
                [
                  "/admin/kits/preview",
                  AdminKitPreviewPage,
                ],
                [
                  "/admin/packing-locations",
                  AdminPackingLocationsPage,
                ],
                [
                  "/admin/shipping-profiles",
                  AdminShippingProfilesPage,
                ],
                [
                  "/admin/shipping-settings",
                  AdminShippingSettingsPage,
                ],
                [
                  "/admin/cart-addons",
                  AdminCartAddonSettingsPage,
                ],
                [
                  "/admin/package-plans",
                  AdminPackagePlansPage,
                ],
              ].map(([path, Page]) => (
                <Route
                  key={path}
                  path={path}
                  element={
                    <AdminRequired>
                      <Page
                        key={accountKey}
                      />
                    </AdminRequired>
                  }
                />
              ))}

              <Route
                path="/admin/dashboard"
                element={
                  <Navigate
                    to="/admin"
                    replace
                  />
                }
              />

              {import.meta.env.DEV &&
                StoreConsolePage && (
                  <Route
                    path="/dev/store"
                    element={
                      <StoreConsolePage />
                    }
                  />
                )}

              <Route
                path="*"
                element={
                  <EmptyState
                    title="This page isn’t in your wardrobe"
                    to="/"
                    label="Back to home"
                  >
                    The link may have changed.
                    Explore GymDrobe from the
                    homepage.
                  </EmptyState>
                }
              />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>

      {!isCheckout && <Footer />}

      {!isRecovery && currentPath !== "/admin/automatic-brand-importer" && (
        <AnalyticsController />
      )}

      <NativeShoppingNavigation />
      <Toast
        message={toast?.message}
        type={toast?.type}
        onClose={closeToast}
      />
    </div>
  );
}

function StorefrontApplication() {
  const { user } = useAuth();

  return (
    <StoreProvider
      key={
        user?.id ||
        user?._id ||
        "guest"
      }
    >
      <ShoppingToolsProvider>
        <Layout />
      </ShoppingToolsProvider>
    </StoreProvider>
  );
}

// A supplier links directly to a single task. Remove the bearer fragment
// before mounting any store navigation, analytics, or shopping providers.
const supplierRequestPage = typeof window !== "undefined" &&
  /^\/supplier\/price-request\/?$/.test(window.location.pathname);
const supplierToken = supplierRequestPage ? window.location.hash.slice(1) : "";
if (supplierRequestPage) window.history.replaceState(null, "", window.location.pathname);
const SupplierResponse = lazy(() => import("./pages/SupplierResponse.jsx"));

export default function App() {
  if (supplierRequestPage) {
    return <Suspense fallback={<p>Opening supplier request…</p>}>
      <SupplierResponse token={supplierToken} />
    </Suspense>;
  }
  return (
    <BrowserRouter>
      {isNativeApp() && (
        <Suspense fallback={null}>
          <NativeAppController />
          <OrderPushController />
        </Suspense>
      )}
      <CatalogProvider>
        <StorefrontApplication />
      </CatalogProvider>
    </BrowserRouter>
  );
}
