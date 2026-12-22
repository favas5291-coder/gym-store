import AvailabilityWatch from "../components/AvailabilityWatch.jsx";
import VerificationPanel from "../components/VerificationPanel.jsx";
import ShoppingReminder from "../components/ShoppingReminder.jsx";
import useTouchTap from "../hooks/useTouchTap.js";
import "../styles/product-gallery-mobile.css";
import "../styles/product-detail.css";
import { isNativeApp } from "../native/platform.js";
import { ArrowRight } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";

import {
  productImageSources,
  colorPhotoSources,
} from "../utils/productImages.js";

import { orderableOffer, defaultPurchaseColor } from "../utils/productPurchase.js";

import ProductOptions from "../components/ProductOptions.jsx";
import DeliveryPincode from "../components/DeliveryPincode.jsx";
import ProductVideo from "../components/ProductVideo.jsx";
import EmptyState from "../components/EmptyState.jsx";
import ProductPhotoViewer from "../components/ProductPhotoViewer.jsx";

import {
  ProductImage,
  categoryPath,
  resolveProductImage,
} from "../components/StorefrontShared.jsx";

import {
  readStorage,
  writeStorage,
} from "../utils/storage.js";

import {
  trackProductView,
} from "../utils/analytics.js";

import {
  useShoppingTools,
} from "../context/ShoppingToolsContext.jsx";

import {
  useStore,
} from "../context/StoreContext.jsx";

import {
  useCatalog,
} from "../context/CatalogContext.jsx";

import useProductReviews from "../hooks/useProductReviews.js";

import {
  buyingInformation,
  customerSpecifications,
  productList,
  productText,
  supplierSizeChart,
} from "../utils/productInformation.js";


function DeliverySectionAnchor({ productId }) {
  const { hash } = useLocation();

  useEffect(() => {
    if (hash !== "#delivery-returns") return;
    const frame = requestAnimationFrame(() => {
      document.getElementById("delivery-returns")?.scrollIntoView({ block: "start", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, productId]);

  return null;
}

function AvailabilityActions({ refresh, children }) {
  const [phase, setPhase] = useState("idle");
  useEffect(() => {
    if (phase !== "checked") return;
    const timer = setTimeout(() => setPhase("idle"), 15000);
    return () => clearTimeout(timer);
  }, [phase]);

  async function recheck() {
    if (phase !== "idle") return;
    setPhase("checking");
    // The route reloads the public detail from the server. A newly orderable
    // result unmounts these controls, and a failed read gets the route retry.
    await refresh();
    setPhase("checked");
  }

  return (
    <div className="gd-preview-actions">
      <button type="button" className="button" disabled={phase !== "idle"} onClick={recheck}>
        {phase === "checking" ? "Checking availability…" : "Check availability again"}
      </button>
      <span role="status">{phase === "checked" && "Ordering is still unavailable for this item."}</span>
      <Link className="text-link" to="/shop?availability=in-stock">Shop available products</Link>
      {children}
    </div>
  );
}

// Keep a stable, keyboard-accessible jump target while downloading the panel.
// A slow or unavailable review chunk must never take down Add to Bag.
function MoreInformation({ near, product, products }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true;
    const reveal = () => import("../components/ProductExtras.jsx").then(
      module => { if (active) setResult({ Panel: module.default }); },
      () => { if (active) setResult({ failed: true }); },
    );
    // Also make the review form reachable by find-in-page, keyboard and
    // assistive software without first having to scroll a placeholder.
    const timer = near || attempt ? null : window.setTimeout(reveal, 3500);
    if (timer === null) reveal();
    return () => { active = false; window.clearTimeout(timer); };
  }, [near, attempt]);

  const Panel = result?.Panel;
  if (Panel) return <Panel product={product} products={products} />;
  const pending = !result?.failed && (near || attempt > 0);
  return <section id="product-reviews" className="reviews-section" style={{ minHeight: 300 }}>
    {pending ? <p role="status">Loading reviews…</p> :
      <button className="text-link" type="button" onClick={() => {
        setResult(null);
        setAttempt(value => value + 1);
      }}>{result?.failed ? "Retry reviews" : "Show reviews"}</button>}
  </section>;
}

function ProductDetail({
  product,
  products,
}) {
  const {
    compareIds = [],
    toggleCompare,
  } = useShoppingTools();

  const {
    notify,
    shoppingKey,
    toggleWishlist,
    wishlist = [],
  } = useStore();

  const {
    rating,
    count,
  } = useProductReviews(product);

  const {publicRoute} = useCatalog();
  const relatedStart = useRef(null);
  const [nearReviews, setNearReviews] = useState(false);
  useEffect(() => {
    const node = relatedStart.current;
    if (!node) return;
    const load = () => {
      setNearReviews(true);
      publicRoute.load("/products?view=cards&limit=8");
    };
    if (!window.IntersectionObserver) { load(); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); load(); }
    }, {rootMargin: "550px"});
    observer.observe(node);
    return () => observer.disconnect();
  }, [publicRoute.load]);
  const productId =
    product.id ?? product._id;

  const information =
    buyingInformation(product);

  const sizeChart =
    supplierSizeChart(product);

  const specifications =
    customerSpecifications(product);

  const description =
    productText(product.description);

  const included =
    productText(product.whatsIncluded);

  const deliveryKey = shoppingKey(
    "gymdrobe-delivery-pincode",
  );

  const recentlyViewedKey = shoppingKey(
    "gymdrobe-recently-viewed",
  );

  useEffect(() => {
    const track = () =>
      trackProductView(product);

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
  }, [product.id, product._id]);

  const location = useLocation();
  const navigate = useNavigate();
  const [
    searchParams,
    setSearchParams,
  ] = useSearchParams();

  // A Router navigation can transition after the tap has already returned.
  // Paint the user's selection immediately while its URL is current.
  const [lastSelection, setLastSelection] = useState(null);
  const displayedParams = lastSelection &&
    window.location.search.slice(1) === lastSelection.toString() ? lastSelection : searchParams;

  const [
    selectedColor,
    setSelectedColor,
  ] = useState(() => {
    const requested =
      searchParams.get("colour");

    return (
      Array.isArray(product.colors) &&
      product.colors.includes(requested)
    )
      ? requested
      : defaultPurchaseColor(product);
  });

  const hasColorPhotos = colorPhotoSources(product, selectedColor).length > 0;
  // Keep the original catalogue key for the bag. A bundled or resized URL
  // can differ from the one saved against the selected colour.
  const gallery = new Map();
  for (const source of productImageSources(product, selectedColor)) {
    const url = resolveProductImage(source);
    if (url && !gallery.has(url)) gallery.set(url, source);
  }
  const images = [...gallery.keys()];

  // Keep the public gallery position alongside colour and size. WebKit can
  // reload the document on Forward with only the URL of the product entry.
  const requestedPhoto = Number(displayedParams.get("photo"));
  const photoIndex = Number.isSafeInteger(requestedPhoto) &&
    requestedPhoto >= 1 && requestedPhoto <= images.length ? requestedPhoto - 1 : 0;
  const activePhoto = images[photoIndex] || "";

  const updateSelection = useCallback(changes => {
    // Router setters close over the last render. A second tap may arrive after
    // the browser URL has changed but before that render has caught up.
    const next = new URLSearchParams(window.location.search);
    for (const [name, value] of Object.entries(changes)) {
      if (value == null || value === "") next.delete(name);
      else next.set(name, value);
    }
    setSearchParams(next, { replace: true, preventScrollReset: true, state: location.state });
    setLastSelection(next);
  }, [setSearchParams, location.state]);

  function choosePhoto(index) {
    updateSelection({ photo: index === 0 ? null : index + 1 });
  }

  const mainPhotoButton = useRef(null);
  const decodedPhotos = useRef(new Map());
  const openingScroll = useRef(null);
  const closingViewer = useRef(false);
  const viewer = location.state?.gymdrobePhotoViewer;
  const viewerOpen = viewer?.id === productId;
  const cardPhoto = location.state?.gymdrobeCardPhoto;
  const [loadedMain, setLoadedMain] = useState("");
  const cardPreview = cardPhoto && String(cardPhoto.id) === String(productId) && cardPhoto.source === activePhoto
    && typeof cardPhoto.currentSrc === "string" && /^https?:\/\//.test(cardPhoto.currentSrc)
    && loadedMain !== activePhoto ? cardPhoto.currentSrc : "";

  function openViewer() {
    if (!activePhoto || viewerOpen || openingScroll.current !== null) return;
    if (cardPreview && !decodedPhotos.current.has(activePhoto)) {
      decodedPhotos.current.set(activePhoto, {url: cardPreview, thumbnail: true});
    }
    openingScroll.current = window.scrollY;
    navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, {
      preventScrollReset: true,
      state: {...location.state, gymdrobePhotoViewer: {id: productId, index: photoIndex, top: window.scrollY}},
    });
  }

  const openPhotoTouch = useTouchTap(openViewer);
  const swipeStart = useRef(null);
  const swipedAt = useRef(-Infinity);
  function movePhoto(direction) {
    const next = photoIndex + direction;
    if (next < 0 || next >= images.length) return;
    choosePhoto(next);
    const strip = mainPhotoButton.current?.parentElement?.querySelector(".thumbnails");
    const thumb = strip?.children[next];
    if (thumb && strip.scrollWidth > strip.clientWidth) {
      const centre = thumb.getBoundingClientRect().left - strip.getBoundingClientRect().left
        + (thumb.clientWidth - strip.clientWidth) / 2;
      strip.scrollBy({ left: centre });
    }
  }

  function startSwipe(event) {
    swipeStart.current = event.isPrimary && images.length > 1 && event.pointerType !== "mouse"
      ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
  }

  function finishSwipe(event) {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) < 40 || Math.abs(dx) < 1.6 * Math.abs(event.clientY - start.y)) return;
    // Some mobile browsers dispatch a click after swiping. Only suppress that
    // pointer click. Keyboard and screen reader activation should still zoom.
    swipedAt.current = event.timeStamp;
    movePhoto(dx < 0 ? 1 : -1);
  }

  function closeViewer() {
    if (!closingViewer.current) {
      closingViewer.current = true;
      navigate(-1);
    }
  }

  useLayoutEffect(() => {
    if (viewerOpen) {
      closingViewer.current = false;
      openingScroll.current = viewer.top;
    } else if (openingScroll.current !== null) {
      const top = openingScroll.current;
      openingScroll.current = null;
      const frame = requestAnimationFrame(() => {
        window.scrollTo({top, behavior: "instant"});
        mainPhotoButton.current?.focus({preventScroll: true});
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [viewerOpen, viewer?.top]);

  function rememberThumbnail(source, target) {
    if (target.tagName === "IMG" && target.naturalWidth && !decodedPhotos.current.has(source)) {
      decodedPhotos.current.set(source, {url: target.currentSrc, thumbnail: true});
    }
  }

  // Match the mobile media frame to the original photograph instead of
  // forcing square/landscape packshots into a tall portrait letterbox.
  // Remember measured proportions across thumbnail and colour switching.
  const [galleryImageRatios, setGalleryImageRatios] = useState({});

  const chooseGalleryColor = useCallback(
    (color, size) => {
      setSelectedColor(color);

      updateSelection({ colour: color, size, photo: null });
    },
    [updateSelection],
  );

  const mainPhotoAspect =
    galleryImageRatios[activePhoto] ?? 0.8;

  function rememberMainPhotoAspect(event) {
    const image = event.target;
    if (image.dataset.cardPreview) return;

    if (
      image?.tagName !== "IMG" ||
      !image.naturalWidth ||
      !image.naturalHeight ||
      !activePhoto
    ) {
      return;
    }

    // A source with unusual proportions stays fully visible (contain),
    // but very tall assets cannot push thumbnails far below the screen.
    decodedPhotos.current.set(activePhoto, {url: image.currentSrc, thumbnail: false});
    setLoadedMain(activePhoto);
    const aspect = Math.round(
      Math.max(0.7, Math.min(1.6, image.naturalWidth / image.naturalHeight)) * 1000,
    ) / 1000;

    setGalleryImageRatios((current) =>
      current[activePhoto] === aspect
        ? current
        : { ...current, [activePhoto]: aspect },
    );
  }

  function galleryProduct(source) {
    return {
      ...product,

      name:
        `${product.name}` +
        (
          selectedColor && hasColorPhotos
            ? ` · ${selectedColor}`
            : " · Default product photo"
        ),

      // Explicit gallery photos should not be replaced
      // again by the shared image component.
      selectedColor: null,
      colorImages: [],
      image: source,
      images: [],
    };
  }

  const isCompared = compareIds.includes(String(productId));
  const saved = wishlist.some(item => String(item.id) === String(productId));

  const highlights = productList(
    Array.isArray(product.highlights) &&
    product.highlights.length
      ? product.highlights
      : product.features,
  );

  const careInstructions = productList(
    product.careInstructions,
  );

  useEffect(() => {
    const saved = readStorage(
      recentlyViewedKey,
      [],
    );

    const recentIds = Array.isArray(saved)
      ? saved
          .filter(
            (value) =>
              typeof value === "string" ||
              typeof value === "number",
          )
          .map(
            (value) =>
              String(value).trim(),
          )
          .filter(Boolean)
      : [];

    writeStorage(
      recentlyViewedKey,
      [
        ...new Set([
          String(productId),

          ...recentIds.filter(
            (value) =>
              value !== String(productId),
          ),
        ]),
      ].slice(0, 8),
    );
  }, [
    productId,
    recentlyViewedKey,
  ]);

  async function share() {
    try {
      const url = `https://www.gymdrobe.com/product/${encodeURIComponent(product.id || product._id)}`;
      if (isNativeApp()) {
        const { Share } = await import("@capacitor/share");
        await Share.share({ title: product.name, url, dialogTitle: "Share product" });
      } else if (navigator.share) {
        await navigator.share({
          title: product.name,
          url,
        });
      } else {
        await navigator.clipboard.writeText(
          url,
        );

        notify("Product link copied.");
      }
    } catch (error) {
      if (error.name !== "AbortError") {
        notify(
          "Copy this page's address to share the product.",
          "info",
        );
      }
    }
  }

  return (
    <div className="product-page">
      <nav
        className="breadcrumb"
        aria-label="Breadcrumb"
      >
        <Link to="/">Home</Link>

        <span aria-hidden="true">
          /
        </span>

        <Link
          to={
            product.category
              ? categoryPath(product.category)
              : "/shop"
          }
        >
          {product.category || "Shop"}
        </Link>

        <span aria-hidden="true">
          /
        </span>

        <span aria-current="page">
          {product.name}
        </span>
      </nav>

      <div className="product-detail-layout">
        <div className="gallery gd-color-gallery">
          <button
            className="main-photo"
            ref={mainPhotoButton}
            type="button"
            disabled={!activePhoto}
            data-gallery-orientation={
              mainPhotoAspect > 1.1
                ? "landscape"
                : mainPhotoAspect >= 0.93
                  ? "square"
                  : "portrait"
            }
            style={{ "--gd-gallery-aspect": mainPhotoAspect }}
            onLoadCapture={rememberMainPhotoAspect}
            {...openPhotoTouch}
            data-swipe={images.length > 1 || undefined}
            onPointerDown={startSwipe}
            onPointerCancel={() => { swipeStart.current = null; }}
            onPointerUp={finishSwipe}
            onClick={event => {
              if (!event.detail || event.timeStamp - swipedAt.current > 400) openViewer();
            }}
            onKeyDown={event => {
              if (images.length > 1 && ["ArrowRight", "ArrowLeft"].includes(event.key)) {
                event.preventDefault();
                movePhoto(event.key === "ArrowRight" ? 1 : -1);
              }
            }}
            aria-label={
              `Enlarge ${product.name} image`
            }
            aria-haspopup="dialog"
          >
            <ProductImage
              product={galleryProduct(
                activePhoto,
              )}
              eager
              fetchPriority="high"
              sizes="(max-width: 700px) 100vw, (max-width: 1100px) 54vw, 48vw"
            />
            {cardPreview && <span className="gd-card-photo-preview" aria-hidden="true">
              <img src={cardPreview} data-card-preview="true" alt="" />
            </span>}
          </button>

          {images.length > 1 && (
            <div
              className="thumbnails"
              role="group"
              aria-label="Product photos"
            >
              {images.map(
                (source, index) => (
                  <button
                    key={source}
                    type="button"
                    aria-label={
                      `View ${
                        selectedColor || "product"
                      } photo ${index + 1}`
                    }
                    aria-pressed={
                      activePhoto === source
                    }
                    onLoadCapture={event => rememberThumbnail(source, event.target)}
                    onClick={() => choosePhoto(index)}
                  >
                    <ProductImage
                      product={galleryProduct(
                        source,
                      )}
                      decorative
                      sizes="(max-width: 700px) 66px, 86px"
                    />
                  </button>
                ),
              )}
            </div>
          )}

          {activePhoto && selectedColor &&
            !hasColorPhotos && (
              <p
                className="muted"
                role="status"
              >
                Showing default product photos.
                Photos for {selectedColor} have
                not been added.
              </p>
            )}

          <div className="gd-gallery-tools">
            <button type="button" onClick={share} aria-label="Share product">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M7.7 10.6 16 6M7.7 13.4 16 18" />
                <circle cx="5" cy="12" r="3" /><circle cx="19" cy="5" r="3" /><circle cx="19" cy="19" r="3" />
              </svg>
              Share
            </button>
            <span role="status">{activePhoto
              ? (images.length > 1 ? `Photo ${photoIndex + 1} of ${images.length} · ` : "") + "Select to zoom"
              : "Photo unavailable"}</span>
          </div>

          <ProductVideo product={product} />
        </div>

        <div className="product-info">
          <div className="product-title-meta">
            <p className="product-brand">
              {productText(product.brand) ||
                "Brand not listed"}
            </p>
          </div>

          <h1>{product.name}</h1>


          {count > 0 ? (
            <a
              className="detail-rating"
              href="#product-reviews"
              onClick={() => setNearReviews(true)}
              aria-label={
                `${rating} out of 5 from ` +
                `${count} reviews. Jump to reviews.`
              }
            >
              <strong>{rating}</strong>{" "}

              <span aria-hidden="true">
                ★
              </span>

              {" · "}

              {count}{" "}
              {count === 1
                ? "review"
                : "reviews"}
            </a>
          ) : (
            <p className="muted">
              No customer reviews yet
            </p>
          )}

          {product.catalogueOnly ? (
            <VerificationPanel product={product} color={selectedColor} onColorChange={chooseGalleryColor}>
              <AvailabilityActions refresh={publicRoute.refresh}>
                <button className="text-link" type="button" aria-pressed={saved}
                  onClick={() => toggleWishlist(product, selectedColor)}>
                  {saved ? "Saved to wishlist" : "Save to wishlist"}
                </button>
              </AvailabilityActions>
            </VerificationPanel>
          ) : <>
          <ShoppingReminder view={{id:String(product._id||product.id),size:displayedParams.get("size")||(product.sizes?.length===1?product.sizes[0]:""),colour:selectedColor||""}}/>
          <ProductOptions
            key={product.cardSummary ? "preview" : "detail"}
            showSupporting={false}
            onSizeChange={size => updateSelection({ size })}
            onColorChange={
              chooseGalleryColor
            }
            product={{
              ...product,
              selectedColor,
              selectedPhoto: hasColorPhotos ? gallery.get(activePhoto) : undefined,
              selectedSize: displayedParams.get("size"),

              returnPolicy:
                information.returns,

              delivery: {
                ...product.delivery,

                estimatedDays:
                  information.deliveryUnavailable
                    ? ""
                    : information.estimate,
              },
            }}
          />

          {!product.cardSummary && !orderableOffer(product) && (
            <AvailabilityActions refresh={publicRoute.refresh} />
          )}

          <div
            className="delivery-box"
            id="delivery-returns"
          >
            <DeliverySectionAnchor productId={productId} />
            <h2>DELIVERY & RETURNS</h2>

            <DeliveryPincode
              product={product}
              storageKey={deliveryKey}
            />

            <details>
              <summary>Shipping charges & return policy</summary>
            <p>
              Shipping charges and eligible offers are calculated
              from your items, pincode and delivery method at checkout.
            </p>

            <p>
              Checkout confirms available standard and express
              delivery options before payment.
            </p>

            <p>
              <strong>Returns:</strong>{" "}
              {information.returns}
            </p>

            {information.returnDetails.map(
              (line, index) => (
                <p key={index}>
                  {line}
                </p>
              ),
            )}

            {isCompared && <Link className="text-link" to="/compare">Compare now</Link>}

            <Link className="text-link" to="/compare?guide=1">
              Ask about delivery or return conditions <ArrowRight className="premium-control-arrow" size={16} strokeWidth={1.7} aria-hidden="true" />
            </Link>
            </details>
          </div>

          </>}
          <AvailabilityWatch product={product} color={selectedColor} />
          <details
            className="product-description"
          >
            <summary>
              PRODUCT DETAILS
            </summary>

            {description ? (
              <p>{description}</p>
            ) : (
              <p>
                Detailed product information has
                not been supplied yet.
              </p>
            )}

            {highlights.length > 0 && (
              <>
                <h3>
                  Listed product features
                </h3>

                <ul>
                  {highlights.map(
                    (feature, index) => (
                      <li
                        key={`${index}-${feature}`}
                      >
                        {feature}
                      </li>
                    ),
                  )}
                </ul>
              </>
            )}

            {included && (
              <p>
                <strong>
                  What's included:
                </strong>{" "}

                {included}
              </p>
            )}

            <dl className="spec-grid">
              {specifications.map(
                ([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ),
              )}
            </dl>
          </details>

          {sizeChart && (
            <details className="product-description">
              <summary>
                SUPPLIER SIZE CHART
              </summary>

              <p className="muted">
                Use the units and measuring
                instructions supplied in this chart.
                Size labels can differ between brands.
              </p>

              <div
                className="comparison-scroll"
                tabIndex={0}
                role="region"
                aria-label="Supplier size chart; scroll to see all columns"
              >
                <table className="data-table">
                  <caption>
                    {sizeChart.caption}
                  </caption>

                  <thead>
                    <tr>
                      {sizeChart.columns.map(
                        (column, index) => (
                          <th
                            key={index}
                            scope="col"
                          >
                            {column}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>

                  <tbody>
                    {sizeChart.rows.map(
                      (row, index) => (
                        <tr key={index}>
                          {row.map(
                            (value, cell) =>
                              cell === 0 ? (
                                <th
                                  key={cell}
                                  scope="row"
                                >
                                  {value}
                                </th>
                              ) : (
                                <td key={cell}>
                                  {value}
                                </td>
                              ),
                          )}
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          <details className="product-description">
            <summary>
              CARE INSTRUCTIONS
            </summary>

            {careInstructions.length ? (
              <ul>
                {careInstructions.map(
                  (line, index) => (
                    <li key={`${index}-${line}`}>
                      {line}
                    </li>
                  ),
                )}
              </ul>
            ) : (
              <p>
                Follow the care label supplied
                with the product.
              </p>
            )}
          </details>

          <div className="bag-links">
            <button
              className="text-link"
              type="button"
              aria-pressed={isCompared}
              onClick={() =>
                toggleCompare(product)
              }
            >
              {isCompared
                ? "✓ Added to comparison"
                : "+ Compare product"}
            </button>

            <Link
              className="text-link"
              to={
                `/help?product=${encodeURIComponent(
                  productId,
                )}`
              }
            >
              Need help choosing?
            </Link>

          </div>
        </div>
      </div>

      <div ref={relatedStart}>
        <MoreInformation near={nearReviews} product={product} products={products} />
      </div>

      {viewerOpen && images.length > 0 && (
        <ProductPhotoViewer name={product.name} color={selectedColor} images={images}
          initialIndex={viewer.index} previews={decodedPhotos.current}
          onClose={closeViewer} />
      )}
    </div>
  );
}

export default function ProductPage() {
  const { id } = useParams();

  const {
    shoppingKey,
  } = useStore();

  const { products, publicRoute } = useCatalog();
  const known = publicRoute.lookup(id)?.row;
  const catalog = products.length ? products : publicRoute.allKnown();
  const product = publicRoute.error?.status === 404 ? null : publicRoute.rows[0] || known ||
    catalog.find(item => [item.id, item._id, item.legacyId, item.slug].some(key => key != null && String(key) === String(id)));
  const error = publicRoute.error?.status === 404 ? "" : publicRoute.error?.message;
  const refreshProducts = publicRoute.refresh;

  if (!product && !publicRoute.ready && !error) {
    return (
      <div role="status">
        <EmptyState title="Loading product…">
          Getting the latest product information
          from GymDrobe.
        </EmptyState>
      </div>
    );
  }

  if (error) {
    return (
      <EmptyState title="Unable to load product">
        <p role="alert">
          {String(error)}
        </p>

        <button
          type="button"
          className="button"
          onClick={refreshProducts}
        >
          Try again
        </button>

        <p>
          <Link
            className="text-link"
            to="/shop"
          >
            Back to shop
          </Link>
        </p>
      </EmptyState>
    );
  }

  if (!product) {
    return (
      <EmptyState title="Product not found">
        This product may no longer be available.{" "}

        <Link
          className="text-link"
          to="/shop"
        >
          Explore our current collection.
        </Link>
      </EmptyState>
    );
  }

  return (
    <ProductDetail
      key={
        `${shoppingKey(
          "gymdrobe-recently-viewed",
        )}:${product.id ?? product._id}`
      }
      product={product}
      products={catalog}
    />
  );
}
