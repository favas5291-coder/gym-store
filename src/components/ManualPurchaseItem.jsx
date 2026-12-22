import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Copy, Package } from "lucide-react";
import { manualRequest } from "../services/manualApi.js";
import { purchaseDraft, purchaseUpdate, purchaseLink, problemStatuses, optionText } from "../utils/manualFulfilment.js";
import { safeCourierUrl } from "../utils/courierTracking.js";
import "../pages/ManualFulfilment.css";

const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
});
const amount = (value) =>
  Number.isFinite(value) ? money.format(value) : "Unknown";
const date = (value) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      }) + " IST"
    : "Unconfirmed";

function Metrics({ entries }) {
  return (
    <dl>
      {entries.map(([title, value]) => (
        <div key={title}>
          <dt>{title}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function RecordForm({ item, onSave, close, problem, locked }) {
  const reconcile = !problem && item.receiptOnly;
  const statuses = problem ? problemStatuses(item) :
    item.purchasedAt ? item.allowedStatuses : ["Purchased"];
  const [draft, setDraft] = useState(() => {
    const initial = purchaseDraft(item);
    return { ...initial, status: problem || !statuses.includes(initial.status) ? statuses[0] : initial.status };
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  function field(name) {
    return {
      name,
      value: draft[name],
      onChange: (e) => setDraft({ ...draft, [name]: e.target.value }),
    };
  }
  async function submit(e) {
    e.preventDefault();
    if (saving || locked) return;
    setError("");
    setSaving(true);
    try {
      await onSave(purchaseUpdate(item, draft));
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }
  return (
    <form onSubmit={submit} autoComplete="off" className="mf-edit">
      <fieldset disabled={saving || locked}>
        <legend>{problem ? "Report a problem" : reconcile ? "Record existing receipt" : "Record this item"}</legend>
        <p>
          {problem
            ? "Select the issue. This flags the item for review. No refund or cancellation is sent."
            : reconcile ? "Use the order number and actual amount from the brand receipt. You can add tracking after saving."
            : "Record totals for the full quantity. Split shared expenses across items once. Leave unknown costs blank. Saving a new purchase records its time."}
        </p>
        <div className="mf-fields">
          <label>
            Status
            <select {...field("status")}>
              {statuses.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {!problem && <>
            <label>
              Brand order number
              <input
                {...field("supplierOrderNumber")}
                readOnly={!!item.purchasedAt}
                required={draft.status === "Purchased"}
              />
            </label>
            <label>
              Purchase amount (₹)
              <input
                {...field("purchaseAmount")}
                inputMode="decimal"
                required={draft.status === "Purchased"}
              />
            </label>
            <label>
              Brand shipping (₹)
              <input {...field("shippingCost")} inputMode="decimal" />
            </label>
            <label>
              Other expenses (₹)
              <input {...field("expenses")} inputMode="decimal" />
            </label>
          </>}
        </div>
        {!problem && <>
          <p>
            Include payment fees, taxes and any extra charges in other expenses.
            Enter 0 for confirmed zero costs.
          </p>
          {!reconcile && <div className="mf-fields">
            <label>
              Courier
              <input
                {...field("courier")}
                required={draft.status === "Shipped"}
              />
            </label>
            <label>
              Tracking number
              <input
                {...field("trackingNumber")}
                required={draft.status === "Shipped"}
              />
            </label>
            <label>
              Tracking URL
              <input
                {...field("trackingUrl")}
                type="url"
                placeholder="https://"
              />
            </label>
            <label>
              Dispatch date
              <input
                {...field("dispatchDate")}
                type="date"
                required={draft.status === "Shipped"}
              />
            </label>
            <label>
              Expected delivery
              <input {...field("expectedDeliveryDate")} type="date" />
            </label>
          </div>}
        </>}
        {reconcile && (
          <label className="mf-receipt-confirm">
            <input
              type="checkbox" required
              checked={draft.receiptConfirmed === true}
              onChange={e => setDraft({ ...draft, receiptConfirmed: e.target.checked })}
            />
            I checked the existing brand receipt for this item, its options and quantity.
          </label>
        )}
        <p>
          Saving only updates this internal record. Manage customer
          notifications, order changes and refunds in{" "}
          <Link to="/admin/orders">Orders</Link>.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="mf-actions">
          <button className="mf-primary" type="submit">
            {saving ? "Saving…" : "Save changes"}
          </button>
          <button type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}

function Countdown({ until, onExpire }) {
  const [now, setNow] = useState(Date.now);
  const end = Date.parse(until);
  const seconds = Math.max(0, Math.ceil((end - now) / 1000));
  const expired = seconds === 0;
  const notified = useRef(false);
  useEffect(() => {
    if (!Number.isFinite(end)) return;
    if (expired) {
      if (!notified.current) {
        notified.current = true;
        onExpire();
      }
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expired, end, onExpire]);
  if (!Number.isFinite(end)) return null;
  return <small role="timer">{expired ? "Takeover window ended. Check the current status." :
    "Time to take over · " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0")}</small>;
}

const links = {
  snapshot: "Original link saved at checkout",
  "current-product": "Older order · matched to the current product",
  "verified-replacement": "Verified replacement link",
};

// Both order screens consume the same private, operator-specific decision.
// Opening a website only reads the decision again. It never records a purchase.
export default function ManualPurchaseItem({ item, token, locked, onChanged, onEditing }) {
  const [mode, setMode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef(null);
  const editing = Boolean(mode);
  const disabled = locked || busy || editing;
  const link = purchaseLink(item);
  const statuses = item.allowedStatuses || [];
  const canRecord = !item.purchasedAt && item.assignedToMe && statuses.includes("Purchased");
  const canLock = item.assignedToMe && statuses.includes("Awaiting supplier receipt");
  const path = "/" + encodeURIComponent(item.id);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (disabled || !item.purchaseState?.startsWith("Waiting for automation")) return;
    const timer = setTimeout(() => onChanged(""), 5000);
    return () => clearTimeout(timer);
  }, [disabled, onChanged, item.purchaseState]);

  function edit(next) {
    setMode(next);
    setNotice("");
    onEditing?.(!!next);
  }

  async function act(action, fields) {
    if (pending.current || locked) return;
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError("");
    setNotice("");
    let tab;
    try {
      if (action === "claim" || action === "release" || action === "save") {
        const receipt = action === "save";
        const body = receipt ? fields :
          { version: item.version, ...(action === "release" && { confirmed: true }) };
        const result = await manualRequest(token, path + (receipt ? "" : "/" + action), signal, body,
          receipt ? "PATCH" : "POST");
        if (signal.aborted) return;
        edit("");
        onChanged(result.message || (receipt ? item.name + " · " + fields.status : "Purchasing status updated."));
        return;
      }
      if (action === "inspect") {
        const {observation} = await manualRequest(token, path + "/recheck", signal, {version:item.version}, "POST");
        if (signal.aborted) return;
        const details = [date(observation.checkedAt), stock[observation.availability] || stock.unknown,
          amount(observation.currentPrice) + " per unit"].join(" · ");
        setNotice((observation.changed ? "Supplier details changed. Review before buying. " : "Brand checked · ") + details);
        return;
      }
      // Reserve the tab within the user gesture so mobile browsers can open
      // it. Navigation happens only after the server revalidates the claim.
      if (action === "open") {
        tab = window.open("about:blank", "_blank");
        if (!tab) {
          setNotice("Allow new tabs or copy the product link.");
          return;
        }
        tab.opener = null;
        tab.document.body.textContent = "Checking purchase assignment…";
      }
      const { item: fresh } = await manualRequest(token, path, signal);
      if (signal.aborted || !link || fresh?.id !== item.id || fresh.version !== item.version ||
          purchaseLink(fresh) !== link || fresh.currentPrice !== item.currentPrice ||
          fresh.availability !== item.availability || fresh.variantId !== item.variantId ||
          fresh.sku !== item.sku || optionText(fresh) !== optionText(item)) {
        throw Error("The assignment or product details changed. Refresh before continuing.");
      }
      if (action === "open") {
        if (tab.closed) return;
        const anchor = tab.document.createElement("a");
        anchor.href = link;
        anchor.rel = "noreferrer noopener";
        anchor.referrerPolicy = "no-referrer";
        tab.document.body.appendChild(anchor);
        anchor.click();
      } else {
        const delivery = action === "delivery";
        const summary = action === "summary";
        const value = delivery ? fresh.deliveryText : summary ? [
          fresh.brand, fresh.name, optionText(fresh),
          fresh.sku && "SKU " + fresh.sku, fresh.brandProductId && "Product " + fresh.brandProductId,
          fresh.variantId && "Variant " + fresh.variantId, fresh.barcode && "Barcode " + fresh.barcode, link,
        ].filter(Boolean).join("\n") : link;
        if (!value) throw Error("Delivery details are unavailable.");
        try {
          await navigator.clipboard.writeText(value);
          setNotice(delivery ? "Delivery details copied. Share only with the authorized fulfilment partner." :
            summary ? "Item details copied without delivery information." : "Product link copied.");
        } catch {
          setNotice("Clipboard unavailable. Allow copying in the browser and try again.");
        }
      }
    } catch (err) {
      tab?.close();
      if (signal.aborted) return;
      if (action === "save" && err.status === 400) throw err;
      edit("");
      setError(err.status || err.message?.startsWith("The assignment") ? err.message :
        "Could not confirm this action. Check the current status before trying again.");
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }

  const tracking = safeCourierUrl(item.trackingUrl);
  const order = item.orderNumber || item.orderId;
  const [failedPhoto, setFailedPhoto] = useState(false);
  const stock = {
    available: "Available",
    unavailable: "Unavailable",
    unknown: "Unconfirmed",
  };
  return (
    <article className="mf-item">
      <header>
        <div>
          <strong>Order #{order}</strong>
          <span>{date(item.createdAt)}</span>
        </div>
        <span className="mf-badge">{item.status}</span>
      </header>
      {!!item.alerts?.length && (
        <div role="alert">
          {item.alerts.map((msg) => (
            <p key={msg}>{msg}</p>
          ))}
        </div>
      )}
      <div className="mf-body">
        <section>
          <div className="mf-product">
            <div className="mf-image">
              {item.image && !failedPhoto ? (
                <img
                  src={item.image}
                  alt=""
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  onError={() => setFailedPhoto(true)}
                />
              ) : (
                <Package size={24} aria-hidden />
              )}
            </div>
            <div>
              <span className="mf-brand">{item.brand}</span>
              <h2>{item.name}</h2>
              <p>{optionText(item)}</p>
              <small>{[item.sku && "SKU " + item.sku, item.variantId && "Variant " + item.variantId]
                .filter(Boolean).join(" · ") || "No supplier identifier recorded"}</small>
            </div>
          </div>
          <p>
            Brand stock ·{" "}
            <strong>{stock[item.availability] || stock.unknown}</strong>
            {Number.isFinite(item.stock) && " · " + item.stock + " units"}
            <br />
            <small>
              {item.lastVerified
                ? "Checked " + date(item.lastVerified)
                : "No recent check"}
            </small>
          </p>
          {item.balance > 0 && (
            <p role="alert">
              Balance due {amount(item.balance)}. Verify who collects it before
              ordering to avoid charging the customer twice.
            </p>
          )}
          <div className="mf-assignment">
            <strong>{item.purchaseState || "Check manual assignment"}</strong>
            <span>Operator · {item.assignedTo || "Unassigned"}</span>
            {item.waitUntil && !disabled && <Countdown key={item.waitUntil} until={item.waitUntil}
              onExpire={() => onChanged("")} />}
          </div>
          {error ? <div role="alert">{error}
            <button type="button" disabled={locked} onClick={() => onChanged("")}>Refresh item</button>
          </div> : <>
            {item.canClaim && Number.isSafeInteger(item.version) && <button type="button" disabled={disabled} className="mf-primary"
              onClick={() => act("claim")}>I'll order this myself</button>}
            {link && <>
              <small>{links[item.linkSource] || "Verified product link"} · {item.sourceDomain}</small>
              {!item.selectedOptionConfirmed && <p><strong>Select these options on the brand site</strong>
                <br />{optionText(item)}</p>}
              <button type="button" disabled={disabled} className="mf-primary" onClick={() => act("open")}>
                Open original product <ArrowUpRight size={17} aria-hidden />
              </button>
              <div className="mf-actions">
                <button type="button" disabled={disabled} onClick={() => act("inspect")}>Recheck stock and price</button>
                <button type="button" disabled={disabled} onClick={() => act("summary")}>Copy item details</button>
                <button type="button" disabled={disabled} onClick={() => act("copy")}>
                  <Copy size={16} aria-hidden /> Copy product link
                </button>
                {item.deliveryText && <button type="button" disabled={disabled} onClick={() => act("delivery")}>
                  <Copy size={16} aria-hidden /> Copy delivery details
                </button>}
              </div>
            </>}
            {canRecord && !link && item.status !== "Awaiting supplier receipt" && <p role="alert">
              {item.receiptOnly ? "Only record an existing receipt. Do not place another order." :
                "Original product link needs review. Do not place a new order."}
            </p>}
            {canLock && (mode === "lock" ?
              <div role="alert">
                <p>If you submitted an order and are waiting for confirmation, lock this item.
                  You can only record the receipt after that. Automatic purchasing stays paused.</p>
                <div className="mf-actions">
                  <button type="button" disabled={busy}
                    onClick={() => act("save", { version: item.version, status: "Awaiting supplier receipt", submitted: true })}>
                    Lock for receipt
                  </button>
                  <button type="button" disabled={busy} onClick={() => edit("")}>Cancel</button>
                </div>
              </div> :
              <button type="button" disabled={disabled} onClick={() => edit("lock")}>
                Submitted, waiting for confirmation
              </button>)}
            {item.canRelease && item.assignedToMe && (mode === "release" ?
              <div role="alert">
                <p>Release only if you have not submitted an order on the brand site. This can restart automatic purchasing.</p>
                <div className="mf-actions">
                  <button type="button" disabled={busy} onClick={() => act("release")}>No order submitted · Release</button>
                  <button type="button" disabled={busy} onClick={() => edit("")}>Keep assignment</button>
                </div>
              </div> :
              <button type="button" disabled={disabled} onClick={() => edit("release")}>Release assignment</button>)}
            {notice && <p role="status">{notice}</p>}
          </>}
        </section>
        <section>
          <details>
            <summary>Order line and original product</summary>
            <Metrics entries={[
              ["GymDrobe order", item.orderId], ["Line", item.id],
              ["Brand product", item.brandProductId || "Unknown"], ["Barcode", item.barcode || "Unknown"],
              ["MRP at checkout", amount(item.mrpAtCheckout)], ["MRP source", item.mrpBasis || "Unknown"],
              ["Checked at order", item.sourceCheckedAt ? date(item.sourceCheckedAt) : "Unknown"],
            ]} />
            {/^[a-f0-9]{24}$/i.test(item.productId) && <Link to={"/product/" + item.productId}>View GymDrobe product</Link>}
          </details>
          <h3>Item pricing</h3>
          <Metrics
            entries={[
              ["GymDrobe per unit", amount(item.unitPrice)],
              ["Brand at checkout per unit", amount(item.sourcePrice)],
              ["Latest brand price per unit", amount(item.currentPrice)],
              ["Price checked", date(item.lastVerified)],
              ["Customer delivery share", amount(item.customerShipping)],
              ["Gross markup", amount(item.markup)],
              ["Estimated contribution", amount(item.estimatedContribution)],
              ...(item.purchaseAmount != null
                ? [["Actual contribution", amount(item.actualContribution)]]
                : []),
            ]}
          />
          <details>
            <summary>Order payment · {item.paymentStatus}</summary>
            <Metrics
              entries={[
                ["Method", item.paymentMethod],
                ["Order status", item.orderStatus],
                ["Whole order", amount(item.orderTotal)],
                ["Paid", amount(item.paid)],
                ["Balance due", amount(item.balance)],
              ]}
            />
          </details>
          {item.supplierOrderNumber && (
            <details>
              <summary>Brand order · {item.supplierOrderNumber}</summary>
              <Metrics
                entries={[
                  ["Purchased", date(item.purchasedAt)],
                  ["Purchase amount", amount(item.purchaseAmount)],
                  ["Brand shipping", amount(item.shippingCost)],
                  ["Other expenses", amount(item.expenses)],
                  ["Courier", item.courier || "—"],
                  ["Tracking", item.trackingNumber || "—"],
                  ["Dispatch", item.dispatchDate?.slice(0, 10) || "—"],
                  ["Due", item.expectedDeliveryDate?.slice(0, 10) || "—"],
                ]}
              />
              {tracking && (
                <a href={tracking} target="_blank" rel="noopener noreferrer">
                  View tracking
                </a>
              )}
            </details>
          )}
          {!editing && !error && <div className="mf-actions">
            {(canRecord || (item.purchasedAt && statuses.length > 0)) &&
              <button type="button" disabled={disabled} onClick={() => edit("receipt")} className="mf-primary">
                {canRecord ? (item.receiptOnly ? "Record existing receipt" : "Record supplier order") : "Update details"}
              </button>}
            {problemStatuses(item).length > 0 &&
              <button type="button" disabled={disabled} onClick={() => edit("problem")}>Report a problem</button>}
          </div>}
          <small>For cancellations, returns or refunds, review <Link to="/admin/orders">Orders</Link>.</small>
        </section>
      </div>
      {(mode === "receipt" || mode === "problem") && (
        <RecordForm item={item} locked={locked} problem={mode === "problem"} onSave={(body) => act("save", body)}
          close={() => edit("")} />
      )}
    </article>
  );
}
