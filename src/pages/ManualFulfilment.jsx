import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { filters, purchaseQuery } from "../utils/manualFulfilment.js";
import { manualRequest } from "../services/manualApi.js";
import ManualPurchaseItem from "../components/ManualPurchaseItem.jsx";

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
        const payload = await manualRequest(token, path, controller.signal);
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
  return (
    <div className="mf-page">
      <Link to="/admin/orders">← All orders</Link>
      <h1>Manual fulfilment</h1>
      <p>
        Take ownership before ordering. Check the exact option and record the supplier receipt here.
        {" "}<Link to="/admin/operations#ops-spending">Brand purchasing settings</Link>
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
          <ManualPurchaseItem
            key={item.id}
            token={token}
            item={item}
            locked={!!editing && editing !== item.id}
            onEditing={(active) => setEditing(active ? item.id : null)}
            onChanged={(message) => {
              setNotice(message);
              refresh();
            }}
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
