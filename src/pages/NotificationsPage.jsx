import CustomerInbox from "../components/CustomerInbox.jsx";
import { Link } from "react-router-dom";
import { useShoppingTools } from "../context/ShoppingToolsContext.jsx";
import { useCatalog } from "../context/CatalogContext.jsx";
import BrandPrice from "../components/BrandPrice.jsx";
import { watchKey } from "../utils/availabilityWatch.js";
import { watchChanges } from "../utils/commerce.js";
import { money } from "../utils/productPricing.js";
import { ProductImage, productPath } from "../components/StorefrontShared.jsx";
import OrderNotificationSettings from "../components/OrderNotificationSettings.jsx";
export default function NotificationsPage() {
  const { watches, watchProduct, alerts, toggleAlert } = useShoppingTools(),
    { products } = useCatalog();
  const items = watchChanges(watches, products);
  return (
    <div className="page narrow">
      <CustomerInbox products={products} alerts={alerts} watches={watches} />
      <OrderNotificationSettings />
      <div className="page-heading">
        <h2>Price & stock watches</h2>
      </div>
      <p className="notice">
        Watches compare the current catalogue with the price and stock when you
        saved a product. Stock alerts check your chosen size and colour while
        you browse GymDrobe on this device. Product alerts in your inbox are separate. Manage them above.
      </p>
      {alerts.map(w => (
        <article className="bag-item" key={watchKey(w)}>
          <div className="bag-copy">
            <h2>{w.name}</h2>
            <strong>{[w.color, w.size].filter(Boolean).join(" · ")}</strong>
            <p>
              {w.ready ? "Available at last check" : "Watching for availability"}
              {Number.isFinite(w.checked) && " · " + new Date(w.checked).toLocaleString()}
            </p>
            <div className="bag-links">
              <Link className="text-link" to={productPath(w.id, { selectedColor: w.color, selectedSize: w.size })}>
                View product
              </Link>
              <button className="text-link" type="button" onClick={() => toggleAlert(w)}>
                Remove stock alert
              </button>
            </div>
          </div>
        </article>
      ))}
      {!items.length && !alerts.length && (
        <div className="empty-state">
          <h2>Keep an eye on your favourites</h2>
          <p>Use “Watch price & availability” on a product page.</p>
          <Link className="button" to="/shop">
            Explore products
          </Link>
        </div>
      )}
      {items.map((w) => (
        <article className="bag-item" key={w.id}>
          <Link className="bag-photo" to={productPath(w.id)}>
            <ProductImage product={w.product} />
          </Link>
          <div className="bag-copy">
            <h2>{w.product.name}</h2>
            {w.product.catalogueOnly ? <p><BrandPrice product={w.product} /></p> : <>
            <p>
              {w.updates.length
                ? w.updates.join(" · ")
                : "No changes since you started watching"}
            </p>
            <strong>{money(w.priceNow)}</strong>
            {w.priceNow !== w.price && (
              <span className="muted"> · Watched at {money(w.price)}</span>
            )}
            <p>{w.stockNow ? "In stock" : "Out of stock"}</p>
            </>}
            <div className="bag-links">
              <Link className="text-link" to={productPath(w.id)}>
                View product
              </Link>
              <button
                className="text-link"
                type="button"
                onClick={() => watchProduct(w.product)}
              >
                Stop watching
              </button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
