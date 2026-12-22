import { previewStatus } from "../utils/previewStatus.js";
import { soldSizes } from "../utils/availabilityWatch.js";
import { orderableOffer, purchaseState } from "../utils/productPurchase.js";
import BrandPrice, { useDeadline } from "./BrandPrice.jsx";
import {
  useCallback,
  useState,
} from "react";

import { Link } from "react-router-dom";
import "./ProductCard.css";
import { ArrowLeftRight, Check, Heart as HeartIcon } from "lucide-react";
import { featuredProductSizes, productGridSizes } from "../utils/responsiveProductImage.js";
import { PremiumButton, TextLink, IconButton } from "./PremiumControls.jsx";

import {
  colorPhotoSources,
  productImageSources,
  usesDefaultPhoto,
} from "../utils/productImages.js";

import {
  firstOptions,
} from "../utils/cartUtils.js";

import {
  useShoppingTools,
} from "../context/ShoppingToolsContext.jsx";

import {
  useStore,
} from "../context/StoreContext.jsx";

import {
  ProductImage,
  productPath,
  priceDetails,
  money,
} from "./StorefrontShared.jsx";

import Modal from "./Modal.jsx";
import ProductOptions from "./QuickAddOptions.jsx";

import { catalogueOffer } from "../utils/catalogueOffer.js";
import useProductReviews from "../hooks/useProductReviews.js";

export default function ProductCard({
  product,
  matchedOffer,
  singleSize = false,
  rememberSwatch = false,
  fromWishlist = false,
  priority = false,
  featured = false,
  photoSizes = featured ? featuredProductSizes : productGridSizes,
  loadPhoto = true,
  ...legacy
}) {
  const item = product || legacy;
  const swatchKey = typeof rememberSwatch === "string" ? rememberSwatch : item.id;
  const [cardColor, setCardColor] = useState(() => {
    const saved = rememberSwatch && window.history.state?.gymdrobeCardColors?.[swatchKey];
    return item.colors?.includes(saved) ? saved : null;
  });
  function previewColor(color) {
    setCardColor(color);
    if (rememberSwatch) {
      const state = window.history.state;
      window.history.replaceState({ ...state, gymdrobeCardColors: {
        ...state?.gymdrobeCardColors, [swatchKey]: color,
      } }, "");
    }
  }
  const [previewAlternate, setPreviewAlternate] = useState(false);

  function warmAlternate() {
    // Touch layouts never display the hover photo. Keep its URL out of the
    // DOM until a mouse or keyboard user actually approaches this card.
    if (window.matchMedia("(hover: hover)").matches) {
      setPreviewAlternate(true);
    }
  }

  const [quickColor, setQuickColor] =
    useState(null);

  const [loadedPhoto, setLoadedPhoto] = useState(null);
  const [quick, setQuick] =
    useState(false);

  const filteredSize = singleSize ? matchedOffer?.size : null;
  const offer = cardColor ? catalogueOffer(item, [cardColor], filteredSize ? [filteredSize] : undefined) :
    matchedOffer || (item.variantPrices?.length ? catalogueOffer(item) : null);
  const initialQuickColor =
    cardColor || offer?.color || (Array.isArray(item.colors) &&
    item.colors.includes(item.selectedColor)
      ? item.selectedColor
      : firstOptions(item).selectedColor);
  // Keep the exact offer in links to its detail page. Quick add should
  // ask for a size before putting a multi-size product straight in the bag.
  const initialQuickSize = filteredSize || (item.sizes?.length > 1 ? item.selectedSize : offer?.size);

  const changeQuickColor = useCallback(
    (color, size) => {
      setQuickColor((current) =>
        current?.id === item.id &&
        current.color === color &&
        current.size === size
          ? current
          : {
              id: item.id,
              color,
              size,
            },
      );
    },
    [item.id],
  );

  const {
    compareIds = [],
    toggleCompare,
  } = useShoppingTools();

  const {
    wishlist,
    toggleWishlist,
  } = useStore();

  function openQuick() {
    setQuickColor({
      id: item.id,
      color: initialQuickColor,
      size: initialQuickSize,
    });

    setQuick(true);
  }

  const saved = wishlist.some(
    (entry) =>
      String(entry.id) === String(item.id),
  );

  const isCompared = compareIds.includes(String(item.id));

  useDeadline(item.previewStatus?.expires);
  useDeadline(item.previewStatus?.retailUntil);
  const available = offer
    ? offer.available && purchaseState(item, offer.size, offer.color, 1).canBuy
    : !filteredSize && !!orderableOffer(item, [initialQuickColor || null]);
  const alternative = !available && initialQuickColor && item.colors?.length > 1
    ? orderableOffer(item, item.colors.filter(value => value !== initialQuickColor), filteredSize ? [filteredSize] : undefined)
    : null;
  const sold = !item.catalogueOnly && !available && !alternative &&
    (item.stockStatus === "out-of-stock" ||
      soldSizes(item, initialQuickColor).length === (item.sizes?.length || 1));
  const missingPrice = item.variantPrices?.length > 0 && offer?.price == null;
  const price = priceDetails(offer ? { ...item, selectedColor: offer.color, selectedSize: offer.size } : item);

  const {
    rating,
    count,
  } = useProductReviews(item);

  const previewProduct = { ...item, selectedColor: initialQuickColor };
  const sources = productImageSources(previewProduct);
  const hasColourPhoto = colorPhotoSources(item, initialQuickColor).length > 0;
  const colourDescription = hasColourPhoto || item.colors?.length === 1
    ? initialQuickColor
    : cardColor ? (sources.length ? `${cardColor} · Default photo` : cardColor)
    : item.colors?.length ? `${item.colors.length} colours` : "";
  const alternateImage =
    sources[1] || null;

  const selectedSource = sources[0];
  const path = productPath(item.id, {
    selectedColor: cardColor || offer?.color || item.selectedColor,
    selectedSize: filteredSize || offer?.size,
  });
  const photoState = loadedPhoto?.source === selectedSource ? {gymdrobeCardPhoto: loadedPhoto} : undefined;
  const rememberPhoto = event => {
    const currentSrc = event.currentTarget.currentSrc || event.currentTarget.src;
    setLoadedPhoto(previous => previous?.source === selectedSource && previous.currentSrc === currentSrc
      ? previous : {id: String(item.id), source: selectedSource, currentSrc});
  };

  const quickSelectedColor =
    quickColor?.id === item.id
      ? quickColor.color
      : initialQuickColor;
  const quickSelection = {
    selectedColor: quickSelectedColor,
    selectedSize: quickColor?.id === item.id ? quickColor.size : initialQuickSize,
  };

  const heart = (
    <IconButton
      className={`card-heart ${saved ? "saved" : ""}`}
      label={`${saved ? "Remove" : "Save"} ${item.name} ${saved ? "from" : "to"} wishlist`}
      aria-pressed={saved}
      onClick={() => toggleWishlist(item, initialQuickColor)}
    >
      <HeartIcon size={19} strokeWidth={1.7} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
    </IconButton>
  );
  const quickLabel = fromWishlist && !initialQuickSize && item.sizes?.length > 1
    ? "Select size"
    : "Quick add";

  return (
    <article className="gm-product-card" data-product-id={item.id ?? item._id} onMouseEnter={warmAlternate} onFocus={warmAlternate}>
      <div className="gm-product-visual">
        <Link
          className="gm-product-image"
          to={path} state={photoState}
          aria-label={`View ${item.name}`}
        >
          {loadPhoto && <ProductImage product={previewProduct}
            onLoad={rememberPhoto} eager={priority} fetchPriority={priority ? "high" : "auto"}
            sizes={photoSizes} />}

          {loadPhoto && alternateImage && previewAlternate && (
            <ProductImage
              className="alternate-photo"
              sizes={photoSizes}
              product={{
                ...item,
                colorImages: [],
                images: [],
                selectedColor: null,
                image: alternateImage,
              }}
              decorative
            />
          )}
        </Link>

        {(item.badge || (featured && !missingPrice && item.offerUntil==null && price.discount > 0)) && (
          <span className="gm-product-badge">
            {item.badge || `${price.discount}% off`}
          </span>
        )}

        {featured && heart}
        {!featured && <div className="gm-card-compare">
          <button type="button" aria-label={`${isCompared ? "Added to comparison" : "Compare"} ${item.name}`} title={isCompared ? "Remove from comparison" : "Compare"} aria-pressed={isCompared} onClick={() => toggleCompare(item)}>
            {isCompared ? <Check size={15} aria-hidden="true" /> : <ArrowLeftRight size={15} aria-hidden="true" />}
            <span className="sr-only">{isCompared ? "Added" : "Compare"}</span>
          </button>
          {isCompared && <Link to="/compare" aria-label="Compare now">Compare now</Link>}
        </div>}

        {sold && (
          <span className="gm-stock-label">
            OUT OF STOCK
          </span>
        )}
      </div>

      <div className="gm-product-copy">
        {count > 0 && (
          <p className="gm-product-proof">
            <span aria-hidden="true">
              ★
            </span>{" "}

            <strong>{rating}</strong>{" "}

            <span>
              ({count}{" "}
              {count === 1
                ? "review"
                : "reviews"})
            </span>
          </p>
        )}


        {!featured && <p className="gm-product-brand">{item.brand || "GymDrobe"}</p>}
        <Link
          to={path} state={photoState}
          className="gm-product-info-link"
          title={item.name}
        >
          <h3>{item.name}</h3>
        </Link>

        {colourDescription && <p className="gm-product-colour">{colourDescription}</p>}
        <p className="gm-product-price">
<BrandPrice product={item} size={offer?.size} color={item.catalogueOnly ? initialQuickColor : offer?.color} price={price.selling}>          <strong>
            {missingPrice ? "Price unavailable" : money(price.selling)}
          </strong>

          {!missingPrice && item.offerUntil==null && price.discount > 0 && (
            <>
              <del>
                {money(price.price)}
              </del>

              {!featured && <span>{price.discount}% OFF</span>}
            </>
          )}
</BrandPrice>        </p>

        <p
          className={
            "gm-product-availability " +
            (
              item.catalogueOnly ? "pending" : available
                ? "available"
                : "unavailable"
            )
          }
        >
          {item.catalogueOnly
            ? previewStatus(item, initialQuickColor).stock
            : available ? "In stock" : alternative ? "Other colours available"
            : sold ? "Out of stock" : "Temporarily unavailable"}
        </p>

        {Array.isArray(item.colors) && item.colors.length > 1 && <div className="card-colors" role="group" aria-label={`${item.name} colours`}>
          {item.colors.slice(0, 4).map(color => <button type="button" key={color} aria-label={`Preview ${color} ${item.name}`} aria-pressed={initialQuickColor === color} title={color} onClick={() => previewColor(color)}>
            <span aria-hidden="true" style={{ backgroundColor: typeof CSS !== "undefined" && CSS.supports("color", color) ? color : "#b2b2a5" }} />
          </button>)}
          {item.colors.length > 4 && <Link to={path} aria-label={`+${item.colors.length - 4} more colours, view all ${item.colors.length} colours`}>+{item.colors.length - 4}</Link>}
        </div>}

        <div className="gm-product-card-cta">
          {!featured && heart}
          {available ? (
            <PremiumButton
              className="button full"
              aria-label={`${quickLabel} ${item.name}`}
              aria-haspopup="dialog"
              onClick={openQuick}
            >{quickLabel}</PremiumButton>
          ) : alternative ? (
            <PremiumButton variant="outline" className="button full"
              to={productPath(item.id, { selectedColor: alternative.color, selectedSize: filteredSize })}>See {alternative.color}</PremiumButton>
          ) : (
            <PremiumButton variant="outline" className="button full" to={path}>View product</PremiumButton>
          )}
        </div>
      </div>

      {quick && !item.catalogueOnly && (
        <Modal
          title={item.name}
          onClose={() => setQuick(false)}
          className="quick-modal"
        >
          <TextLink className="compare-toggle" aria-pressed={isCompared} onClick={() => toggleCompare(item)}>{isCompared ? "Added to comparison" : "Compare"}</TextLink>
          <div className="quick-layout">
            <ProductImage
              product={{
                ...item,
                selectedColor: quickSelectedColor,
              }}
              eager
            />

            <div>
              <p className="eyebrow">
                {item.brand || "GymDrobe"}
              </p>
              {usesDefaultPhoto(item, quickSelectedColor) && (
                <p className="muted" role="status">Default photo shown. No photo for {quickSelectedColor}.</p>
              )}

              {count > 0 && (
                <p className="gm-product-proof">
                  <strong>
                    {rating} ★
                  </strong>{" "}

                  <span>
                    {count}{" "}
                    {count === 1
                      ? "review"
                      : "reviews"}
                  </span>
                </p>
              )}

              <ProductOptions
                key={item.id}
                product={{ ...item, ...quickSelection }}
                onColorChange={changeQuickColor}
                onSizeChange={size => changeQuickColor(quickSelectedColor, size)}
                onAdded={() => setQuick(false)}
              />

              <TextLink className="text-link" to={productPath(item.id, quickSelection)} onClick={() => setQuick(false)}>View full product details</TextLink>
            </div>
          </div>
        </Modal>
      )}
    </article>
  );
}
