import { useEffect, useState } from "react";
import {
  asMap,
  options,
  prices,
  saveSupplierCsv,
} from "../utils/supplierRequest";
import { readSheet } from "../utils/supplierSheet";
import "./AutomaticBrandImporter.css";

const api = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");
async function send(action, token, payload = {}, signal) {
  const response = await fetch(api + "/supplier-prices/" + action, {
    method: "POST",
    signal,
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, ...payload }),
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw Error("The supplier request is temporarily unavailable.");
  }
  if (!response.ok)
    throw Error(data?.message || "This request is unavailable.");
  return data;
}

export default function SupplierResponse({ token: initialToken }) {
  const [token] = useState(initialToken);
  const [request, display] = useState(null),
    [done, finish] = useState(false);
  const [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const [values, fill] = useState(new Map()),
    [show, more] = useState(8);
  const [name, identify] = useState(""),
    [confirmed, confirm] = useState(false);
  useEffect(() => {
    document.title = "GymDrobe | Supplier prices";
    if (!/^[a-f0-9]{64}$/.test(token)) {
      fail("Open the original private link in the message from GymDrobe.");
      return;
    }
    const abort = new AbortController();
    send("open", token, {}, abort.signal)
      .then(display)
      .catch((e) => {
        if (!abort.signal.aborted) fail(e.message);
      });
    return () => abort.abort();
  }, [token]);
  const run = async (fn) => {
    lock(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(e.message);
    } finally {
      lock(false);
    }
  };
  function upload(file) {
    if (!file) return;
    run(async () => {
      const map = asMap(await readSheet(file, request.rows));
      const allowed = new Set(options(request.rows).map((v) => v.key));
      if ([...map.keys()].some((key) => !allowed.has(key)))
        throw Error(
          "Please use the downloaded spreadsheet and keep each variant ID.",
        );
      fill(map);
      confirm(false);
    });
  }
  function submit() {
    run(async () => {
      const invalid = options(request.rows).find((item) => {
        const value = values.get(item.key);
        return (
          value &&
          (!/^\d{1,8}(?:\.\d{1,2})?$/.test(value) || Number(value) <= 0)
        );
      });
      if (invalid)
        throw Error(
          "Enter a positive amount in rupees for " +
            [invalid.name, invalid.option, invalid.sku]
              .filter(Boolean)
              .join(" · ") +
            ".",
        );
      const reply = await send("submit", token, {
        name,
        confirm: confirmed,
        mrps: prices(values),
      });
      if (!reply.received)
        throw Error("Your submission could not be confirmed.");
      finish(true);
    });
  }

  return (
    <main
      className="pi-page"
      style={{ maxWidth: 700, overflowWrap: "anywhere" }}
    >
      <strong>GymDrobe · Supplier request</strong>
      {done ? (
        <h1>Thank you. Your prices are with GymDrobe for review.</h1>
      ) : request ? (
        <>
          <h1>{request.brand} maximum retail prices</h1>
          <p>
            Enter the manufacturer’s maximum retail price (MRP) in INR,
            inclusive of taxes. Leave unconfirmed prices blank. This private
            link accepts one response until{" "}
            {new Date(request.expires).toLocaleString("en-IN")}.
          </p>
          <section className="pi-panel">
            <button type="button" onClick={() => saveSupplierCsv(request.rows)}>
              Download spreadsheet
            </button>
            <label>
              Upload completed CSV or Excel file
              <input
                type="file"
                disabled={busy}
                accept=".csv,.xlsx"
                onChange={(e) => {
                  upload(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <p>
              Or enter individual prices below. Uploading a spreadsheet replaces
              the current entries.
            </p>
            {request.rows.slice(0, show).map((r) => (
              <article key={r.key}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  {r.image && (
                    <img
                      onError={(event) => {
                        event.currentTarget.style.display = "none";
                      }}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      alt=""
                      width="54"
                      height="64"
                      style={{ objectFit: "contain" }}
                      src={r.image}
                    />
                  )}
                  <strong>
                    {r.url ? (
                      <a href={r.url} target="_blank" rel="noopener noreferrer">
                        {r.name}
                      </a>
                    ) : (
                      r.name
                    )}
                  </strong>
                </div>
                <div className="pi-fields">
                  {r.variants.map((v) => {
                    const key = v.key === "v_undefined" ? r.key : v.key;
                    return (
                      <label key={key}>
                        {[v.option, v.sku, "MRP (₹)"]
                          .filter(Boolean)
                          .join(" · ")}
                        <input
                          type="text"
                          maxLength={11}
                          inputMode="decimal"
                          disabled={busy}
                          value={values.get(key) || ""}
                          onChange={(e) => {
                            const next = new Map(values),
                              value = e.target.value.trim();
                            if (value) next.set(key, value);
                            else next.delete(key);
                            fill(next);
                            confirm(false);
                          }}
                        />
                      </label>
                    );
                  })}
                </div>
              </article>
            ))}
            {request.rows.length > show && (
              <button type="button" onClick={() => more(show + 8)}>
                Show more products
              </button>
            )}
          </section>
          <section className="pi-panel">
            <label>
              Your name
              <input
                type="text"
                value={name}
                disabled={busy}
                maxLength={120}
                onChange={(e) => identify(e.target.value)}
              />
            </label>
            <div className="pi-toggles">
              <label>
                <input
                  type="checkbox"
                  style={{ flex: "0 0 20px" }}
                  disabled={busy}
                  checked={confirmed}
                  onChange={(e) => confirm(e.target.checked)}
                />
                I am authorized to confirm these manufacturer MRPs for the
                indicated products and variants.
              </label>
            </div>
            <button
              type="button"
              disabled={
                busy || !confirmed || name.trim().length < 2 || !values.size
              }
              onClick={submit}
            >
              Submit {values.size} {values.size === 1 ? "price" : "prices"} for
              review
            </button>
          </section>
        </>
      ) : (
        !error && <p role="status">Checking your link…</p>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
