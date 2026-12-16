import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ProductImage } from "./StorefrontShared.jsx";
import ManualPurchaseItem from "./ManualPurchaseItem.jsx";
import { manualRequest } from "../services/manualApi.js";
import { safeMeeshoLink } from "../utils/meeshoUrl.js";

// Refetch only the affected line. Replacing the full order here would discard
// unsaved tracking or fulfilment edits for other items in this order.
function OrderPurchase({ initial, token, locked }) {
  const [revision, refresh] = useState(0);
  const [item, setItem] = useState(initial);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (editing) return;
    const controller = new AbortController();
    const { signal } = controller;
    let pending = false;
    async function load() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const data = await manualRequest(token, "/" + encodeURIComponent(initial.id), signal);
        if (data?.item?.id !== initial.id) throw Error();
        if (!signal.aborted) {
          setItem(data.item);
          setError("");
        }
      } catch {
        if (!signal.aborted) {
          setError("Could not confirm this item. Check its latest status before continuing.");
          setItem(null);
        }
      } finally {
        pending = false;
      }
    }
    if (revision) load();
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", load);
    };
  }, [revision, initial.id, token, editing]);
  function changed(message) {
    setItem(null);
    setNotice(message);
    setError("");
    refresh(value => value + 1);
  }
  return (
    <div className="mf-page mf-inline">
      {notice && <p role="status">{notice}</p>}
      {error ? <p role="alert">{error} <button type="button" onClick={() => changed("")}>Refresh item</button></p> :
        item ? <ManualPurchaseItem key={item.version} item={item} token={token} locked={locked}
          onEditing={setEditing} onChanged={changed} /> : <p role="status">Checking assignment…</p>}
      <Link to={"/admin/manual-fulfilment?orderId=" + encodeURIComponent(initial.orderId)}>View this order in Manual fulfilment</Link>
    </div>
  );
}

export default function AdminItemSourcing({ item, token, locked }) {
  const [notice, setNotice] = useState("");
  const sourcing = item.sourcing || {};
  const purchase = sourcing.purchase;
  if (purchase?.id && Number.isSafeInteger(purchase.version)) {
    return <OrderPurchase key={purchase.id + ":" + purchase.version} initial={purchase} token={token} locked={locked} />;
  }

  // A reference for a legacy, non-managed line never grants buying rights.
  // An incomplete purchasing decision must not fall through to a legacy URL.
  const reference = !purchase && ["snapshot", "current-product"].includes(sourcing.source)
    ? safeMeeshoLink(sourcing.meeshoProductLink) : "";
  async function copy() {
    try {
      await navigator.clipboard.writeText(reference);
      setNotice("Reference link copied.");
    } catch {
      setNotice("Use the browser to copy the reference link.");
    }
  }
  return (
    <div className="mf-reference">
      <ProductImage product={item} className="admin-sourcing-image" />
      <div>
        <strong>{item.name}</strong>
        <p className="muted">
          Quantity {item.quantity}
          {item.selectedSize && " · " + (sourcing.sizeLabel || "Size") + " " + item.selectedSize}
          {item.selectedColor && " · " + (sourcing.colorLabel || "Colour") + " " + item.selectedColor}
          {item.sku && " · SKU " + item.sku}
        </p>
        {reference ? <>
          <p>{sourcing.source === "snapshot" ? "Link saved at checkout." : "Older order · matched to the current product."}
            {" "}For reference only. Check fulfilment before taking action.</p>
          <div className="purchase-actions">
            <a className="button secondary compact" href={reference} target="_blank" rel="noopener noreferrer"
              referrerPolicy="no-referrer">Open Product Website</a>
            <button type="button" className="button secondary compact" onClick={copy}>Copy Link</button>
          </div>
        </> : <p className="muted">{purchase?.purchaseState || "No verified product link for this item."}</p>}
        {notice && <p role="status">{notice}</p>}
      </div>
    </div>
  );
}
