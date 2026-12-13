import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowUpRight, Copy, Package, RefreshCw } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  filters,
  productLink,
  purchaseDraft,
  purchaseQuery,
  purchaseUpdate,
} from "../utils/manualFulfilment.js";
import { safeCourierUrl } from "../utils/courierTracking.js";
import "./ManualFulfilment.css";

const base =
  (import.meta.env.VITE_API_URL || "http://localhost:5000/api")
    .trim()
    .replace(/\/+$/, "") + "/admin/manual-fulfilment";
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

async function request(token, path, signal, body) {
  const res = await fetch(base + path, {
    method: body ? "PATCH" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      ...(body && { "Content-Type": "application/json" }),
    },
    cache: "no-store",
    redirect: "error",
    signal,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw Error(
      data?.message ||
        "Could not verify the latest order details. Refresh the list.",
    );
  }
  return data;
}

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

function Delivery({ details }) {
  const [notice, setNotice] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(details);
      setNotice(
        "Delivery details copied. Share only with the authorized fulfilment partner.",
      );
    } catch {
      setNotice("Open Delivery address below to copy the details manually.");
    }
  }
  if (!details) return <p>Delivery details unavailable</p>;
  return (
    <>
      <button onClick={copy}>
        <Copy size={16} aria-hidden /> Copy delivery details
      </button>
      {notice && <p role="status">{notice}</p>}
      <details>
        <summary>Delivery address</summary>
        <address>{details}</address>
      </details>
    </>
  );
}

function RecordForm({ item, onSave, close }) {
  const [draft, setDraft] = useState(() => purchaseDraft(item));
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
    if (saving) return;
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
      <fieldset disabled={saving}>
        <legend>Record this item</legend>
        <p>
          Record totals for this item across the full quantity. Split shared
          expenses across items once. Leave unknown costs blank.
        </p>
        <div className="mf-fields">
          <label>
            Status
            <select {...field("status")}>
              {item.allowedStatuses.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Brand order number
            <input
              {...field("supplierOrderNumber")}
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
        </div>
        <p>
          Include payment fees, taxes and any extra charges in other expenses.
          Enter 0 for confirmed zero costs.
        </p>
        <div className="mf-fields">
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
        </div>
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

function Item({ item, editing, edit, save, locked }) {
  const link = productLink(item.sourceUrl);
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
              <p>
                {[item.color, item.size, "Qty " + item.quantity]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </div>
          <p>
            Brand stock ·{" "}
            <strong>{stock[item.availability] || stock.unknown}</strong>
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
          {link ? (
            <a
              className="mf-link"
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
            >
              Open original product <ArrowUpRight size={17} aria-hidden />
            </a>
          ) : (
            <p>Original product link unavailable</p>
          )}
          {item.allowedStatuses?.includes("Purchased") && (
            <Delivery details={item.deliveryText} />
          )}
        </section>
        <section>
          <h3>Item pricing</h3>
          <Metrics
            entries={[
              ["GymDrobe per unit", amount(item.unitPrice)],
              ["Brand at checkout per unit", amount(item.sourcePrice)],
              ["Latest brand price per unit", amount(item.currentPrice)],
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
          {!editing && item.allowedStatuses?.length > 0 && (
            <button disabled={locked} onClick={edit} className="mf-primary">
              {item.status === "Awaiting purchase"
                ? "Record purchase"
                : "Update details"}
            </button>
          )}
        </section>
      </div>
      {editing && (
        <RecordForm item={item} onSave={save} close={() => edit(null)} />
      )}
    </article>
  );
}

export default function ManualFulfilment() {
  const { token, user, loading } = useAuth();
  if (loading) return <p role="status">Checking your account…</p>;
  if (!token || user?.role !== "admin")
    return <p role="alert">Administrator access required.</p>;
  return <PurchaseQueue key={user.id || user._id} token={token} />;
}

function PurchaseQueue({ token }) {
  const [params, navigate] = useSearchParams();
  const query = purchaseQuery(params);
  const path = "?" + query;
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [version, reload] = useState(0);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");
  const page = Number(query.get("page"));
  const data = result?.path === path ? result : null;
  function refresh() {
    setResult(null);
    reload((v) => v + 1);
  }
  useEffect(() => {
    setEditing(null);
    setError("");
  }, [path, version]);
  useEffect(() => {
    // Never replace the order snapshot behind an open form. PATCH checks
    // that snapshot's version if another administrator edited it meanwhile.
    if (editing) return;
    const controller = new AbortController();
    let pending = false;
    async function load() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const payload = await request(token, path, controller.signal);
        if (!controller.signal.aborted) {
          setResult({ ...payload, path });
          setError("");
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setResult(null);
          setError(err.message);
        }
      } finally {
        pending = false;
      }
    }
    load();
    const timer = window.setInterval(load, 60000);
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [path, token, version, editing]);
  function go(changes) {
    setNotice("");
    navigate({ ...Object.fromEntries(query), page: "1", ...changes });
  }
  async function save(item, body) {
    await request(token, "/" + encodeURIComponent(item.id), undefined, body);
    setNotice("Saved " + item.name + " · " + body.status);
    setEditing(null);
    refresh();
  }
  return (
    <div className="mf-page">
      <Link to="/admin/orders">← All orders</Link>
      <h1>Manual fulfilment</h1>
      <p>
        Check the exact option on the brand website and place the order
        yourself. Record each purchase here.
      </p>
      <div className="mf-toolbar">
        <div role="group" aria-label="Filter purchases">
          {Object.entries(filters).map(([value, label]) => (
            <button
              key={value}
              disabled={!!editing}
              aria-pressed={query.get("filter") === value}
              onClick={() => go({ filter: value })}
            >
              {label}
            </button>
          ))}
        </div>
        <form
          key={path}
          onSubmit={(e) => {
            e.preventDefault();
            const id = e.currentTarget.elements.orderId.value.trim();
            go({ orderId: id, ...(id && { filter: "all" }) });
          }}
        >
          <input
            disabled={!!editing}
            type="search"
            aria-label="Order number"
            placeholder="Order number"
            name="orderId"
            defaultValue={query.get("orderId") || ""}
          />
          <button disabled={!!editing}>Find</button>
        </form>
      </div>
      <div className="mf-actions">
        {data && (
          <strong>
            {data.total} {data.total === 1 ? "item" : "items"}
          </strong>
        )}
        {query.get("orderId") && (
          <button disabled={!!editing} onClick={() => go({ orderId: "" })}>
            Clear search
          </button>
        )}
        <button className="mf-refresh" disabled={!!editing} onClick={refresh}>
          <RefreshCw size={15} aria-hidden /> Refresh
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Checking orders…</p>
      ) : data.items.length === 0 ? (
        <p className="mf-empty">No items in this view.</p>
      ) : (
        data.items.map((item) => (
          <Item
            key={item.id}
            item={item}
            editing={item.id === editing}
            locked={!!editing}
            edit={(value) => setEditing(value === null ? null : item.id)}
            save={(body) => save(item, body)}
          />
        ))
      )}
      {data && (page > 1 || data.pages > 1) && (
        <div className="mf-actions">
          <button
            onClick={() => go({ page: page - 1 })}
            disabled={!!editing || page <= 1}
          >
            Previous
          </button>
          <span>
            Page {page} of {data.pages}
          </span>
          <button
            onClick={() => go({ page: page + 1 })}
            disabled={!!editing || page >= data.pages}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
