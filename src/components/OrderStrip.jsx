import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, RotateCcw } from "lucide-react";
import { useCatalog } from "../context/CatalogContext.jsx";
import { orderIdentifier, orderTimestamp, orderPaymentSummary } from "../utils/customerOrders.js";
import { deliveryEstimate } from "../utils/orderTracking.js";
import { purchaseState } from "../utils/productPurchase.js";
import { findReturnProduct } from "../utils/customerReturns.js";
import { ProductImage, productPath } from "./StorefrontShared.jsx";
import { formatOrderStatus } from "./OrderPaymentDetails.jsx";

function shortDate(value) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata",
  });
}

export function Arrival({ order }) {
  const shipments = order.supplierShipments ?? [];
  if (!Array.isArray(shipments) || shipments.length > 1 || order.tracking?.exception ||
      !["confirmed", "processing", "packed", "shipped", "out-for-delivery"].includes(order.status)) return null;
  const parcel = shipments[0];
  if (parcel?.deliveredAt ||
      ["delivery-failed", "delayed", "attempt-failed", "cancelled", "returned-to-origin"].includes(parcel?.status)) return null;
  const due = deliveryEstimate(parcel ? parcel.expectedDelivery : order.tracking?.estimatedDelivery);
  return due && !due.overdue ? <small className="gd-arrival">Expected by {due.label}</small> : null;
}

export function RecentOrders({ orders }) {
  return <div className="gd-account-order-list">
    {orders.map(order => {
      const id = order.id || order._id || orderIdentifier(order);
      const first = order.items.find(item => item && typeof item.name === "string");
      const time = orderTimestamp(order);
      const status = orderPaymentSummary(order).awaitingConfirmation
        ? "Awaiting confirmation" : order.status === "packed" ? "Packed" : formatOrderStatus(order.status);
      return <Link className="gd-account-order" key={id} to={"/orders/" + encodeURIComponent(id)}>
        {first && <ProductImage product={first} decorative sizes="62px"/>}
        <span>
          <em>{order.metadata?.demo ? "Test · " : ""}{status || "Check status"}</em>
          <strong>{first?.name || order.orderNumber || id}</strong>
          {first && order.items.length > 1 && <small>+ {order.items.length - 1} more</small>}
          {time && <small>Ordered {shortDate(time)}</small>}
          <Arrival order={order}/>
        </span>
        <ChevronRight size={16} aria-hidden="true"/>
      </Link>;
    })}
  </div>;
}

// Reopen the exact selection for review. A historical purchase is never a live stock or price quote.
export function BuyAgain({ orders }) {
  const { products, catalogReady } = useCatalog();
  const picks = useMemo(() => {
    const items = new Map();
    if (!catalogReady) return [];
    const delivered = orders.filter(o => o.status === "delivered" && !o.metadata?.demo)
      .sort((a,b) => (orderTimestamp(b) || 0) - (orderTimestamp(a) || 0));
    for (const order of delivered.slice(0, 10)) {
      for (const item of order.items) {
        if (!item || item.kitGroup) continue;
        const product = findReturnProduct(products, item);
        if (!product?.id || product.isActive === false) continue;
        if (!purchaseState(product, item.selectedSize, item.selectedColor, 1).canBuy) continue;
        const to = productPath(product.id, item);
        if (!items.has(to)) items.set(to, { product, item, to });
        if (items.size === 8) return [...items.values()];
      }
    }
    return [...items.values()];
  }, [orders, products, catalogReady]);
  if (!picks.length) return null;
  return <section className="gd-buy-again" aria-label="Buy again">
    <h2><RotateCcw size={17} aria-hidden="true"/> Buy again</h2>
    <div>
      {picks.map(({ product, item, to }) =>
        <Link key={to} to={to}>
          <ProductImage product={product} decorative sizes="128px"/>
          <strong>{product.name}</strong>
          <small>{[item.selectedColor, item.selectedSize].filter(Boolean).join(" · ")}</small>
          <span>Check options →</span>
        </Link>
      )}
    </div>
  </section>;
}
