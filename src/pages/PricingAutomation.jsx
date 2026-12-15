import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { request, frequencies } from "./AutomaticBrandImporter";
import PriceRule from "../components/PriceRule";
import { priceMethods, rupees } from "../utils/smartPrice";
import "./PricingAutomation.css";
const initial = {
  priceMode: "smart99",
  pricingBasis: "retail",
  fixedAmount: 99,
  markup: 10,
  rounding: "paise",
  syncPrice: true,
  autoOffers: true,
  offerCollection: true,
  minBadge: 1,
};
const labels = {
  comparisons: "Eligible comparisons",
  badges: "With badges",
  missingReference: "No brand list price",
  products: "Imported products",
  automatic: "Automatic",
  manual: "Manual",
  smart99: "Using smart ₹99",
  percentage: "Percentage",
  eligible: "Eligible for repricing",
  review: "Need review",
  aboveMRP: "Above MRP",
  protected: "Protected prices",
  increases: "With increases",
  reductions: "With reductions",
  updatedToday: "Updated today",
  failed: "Failed jobs today",
  missingPrice: "Missing listing price",
  stale: "Stale source",
};
const time = (t) =>
  t
    ? new Date(t).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
const describe = (r) =>
  [
    priceMethods[r.priceMode],
    r.priceMode === "percentage"
      ? r.markup + "%"
      : r.priceMode === "fixed"
        ? "₹" + r.fixedAmount
        : "",
    r.pricingBasis === "retail" ? "retail" : "supplier cost",
    r.syncPrice ? "sync on" : "sync off",
  ]
    .filter(Boolean)
    .join(" · ");
function download(rows) {
  const csv = [
    [
      "Brand",
      "Product",
      "Size",
      "Colour",
      "Brand list INR",
      "Savings INR",
      "Percent off",
      "Source INR",
      "MRP",
      "Supplier cost",
      "Current INR",
      "Proposed INR",
      "Base markup",
      "Rounding",
      "Profit",
      "Protected",
      "Review",
    ],
    ...rows.flatMap((r) =>
      r.options.map((o) => [
        r.brand,
        r.name,
        o.size,
        o.color,
        o.regularPrice,
        o.comparison?.savings / 100 || "",
        o.comparison?.percent ?? "",
        o.retail,
        o.mrp,
        o.supplierCost,
        ...[
          o.current,
          o.proposed,
          o.baseMarkupPaise,
          o.adjustmentPaise,
          o.profitPaise,
        ].map((v) => (v == null ? "" : v / 100)),
        r.override,
        r.issues.join(" / "),
      ]),
    ),
  ]
    .map((line) =>
      line
        .map(
          (v) =>
            '"' +
            String(v ?? "")
              .replace(/^\s*[=+@-]/, "'$&")
              .replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv" }));
  a.download = "gymdrobe-pricing.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function MrpEvidence({ token, listing }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const path = "/pricing/evidence/" + encodeURIComponent(listing);
    request(token, path, "GET", undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ error: true });
      });
    return () => controller.abort();
  }, [token, listing, open]);
  return (
    <>
      <button type="button" className="quiet" aria-expanded={open}
        onClick={() => { setResult(null); setOpen(!open); }}>
        {open ? "Hide" : "View"} MRP evidence
      </button>
      {open && (
        <section aria-label="MRP evidence by variant">
          {!result ? (
            <p role="status">Reading saved evidence…</p>
          ) : result.error ? (
            <p role="alert">Couldn’t load evidence. Close and reopen to retry.</p>
          ) : (
            <>
              <p>Saved evidence only · Times in IST · A dash means no record.</p>
              {!result.options.length && <p>No options recorded.</p>}
              {result.options.map((v, i) => (
                <article key={i}>
                  <b>{[v.color, v.size, v.sku].filter(Boolean).join(" · ") || "Standard"}</b>
                  <p>MRP {rupees(v.verifiedMRPPaise)} · {v.verificationStatus}
                    {v.evidenceType && " · " + v.evidenceType}</p>
                  <p>Product {v.productId || "—"} · Variant {v.variantId || "—"}</p>
                  <p>Last checked {time(v.lastCheckedAt)} · Verified {time(v.verifiedAt)} · Expires {time(v.expiresAt)}</p>
                  {v.evidenceReference && <p>Reference {v.evidenceReference}</p>}
                  {v.evidenceURL?.startsWith("https://") && (
                    <a target="_blank" rel="noopener noreferrer" href={v.evidenceURL}>
                      Open official variant page
                    </a>
                  )}
                </article>
              ))}
            </>
          )}
        </section>
      )}
    </>
  );
}
export default function PricingAutomation() {
  const { token } = useAuth();
  const [params, setParams] = useSearchParams();
  const source = params.get("source") || "";
  const [brands, setBrands] = useState([]),
    [rule, change] = useState(initial),
    [plan, show] = useState(null),
    [message, say] = useState(""),
    [busy, lock] = useState(false),
    [events, history] = useState(null),
    [limit, expand] = useState(20),
    [filter, select] = useState("");
  const brand = brands.find((c) => c.id === source);
  async function load() {
    const { sources } = await request(token);
    setBrands(sources);
  }
  useEffect(() => {
    load().catch((e) => say(e.message));
  }, [token]);
  const set = (k, v) => {
    change((r) => ({ ...r, [k]: v }));
    show(null);
    say("");
  };
  async function run(fn) {
    if (busy) return;
    lock(true);
    say("");
    try {
      await fn();
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  const post = (url, body) => request(token, "/pricing/" + url, "POST", body);
  function preview(action, chosen = rule) {
    const input = { source, action, rule: chosen };
    run(async () => {
      show(null);
      expand(20);
      select("");
      const result = await post("preview", input);
      show({ ...result, input });
    });
  }
  function confirm() {
    run(async () => {
      const res = await post("apply", {
        ...plan.input,
        token: plan.token,
        confirm: true,
      });
      show(null);
      say(
        "Rules saved for " +
          res.count +
          " connection(s). Active connections will recheck the source before updating prices. Paused connections stay paused.",
      );
      await load();
    });
  }
  function getHistory(after = "") {
    run(async () => {
      const data = await request(
        token,
        "/pricing/history?" + new URLSearchParams({ source, after }),
      );
      history(after ? [...events, ...data.events] : data.events);
    });
  }
  const rows =
    plan?.rows.filter((r) =>
      filter === "review"
        ? r.issues.length
        : filter === "protected"
          ? r.override
          : true,
    ) || [];
  return (
    <section className="pi-page gd-prices">
      <Link to="/admin/brands">← Brands</Link>
      <h1>Pricing Automation</h1>
      <p>
        New brands add at least ₹99 to the current selling price and round up to
        a price ending in 99. Preview a new rule before applying it to existing
        products.
      </p>
      <fieldset className="pi-panel" disabled={busy}>
        <label>
          Brand
          <select
            value={source}
            onChange={(e) => {
              setParams(e.target.value ? { source: e.target.value } : {});
              show(null);
              history(null);
              say("");
              const selected = brands.find((c) => c.id === e.target.value);
              change(
                selected
                  ? {
                      ...initial,
                      ...Object.fromEntries(
                        Object.keys(initial).map((k) => [
                          k,
                          selected[k] ?? initial[k],
                        ]),
                      ),
                    }
                  : initial,
              );
            }}
          >
            <option value="">All imported brands</option>
            {brands.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {(brand ? [brand] : brands).map((c) => (
          <details key={c.id} open={!!brand || brands.length === 1}>
            <summary>
              {c.name} · {priceMethods[c.priceMode]}
            </summary>
            <p>
              {describe(c)} · {frequencies.find(([n]) => n === c.interval)?.[1]}
              {c.paused ? " · Paused" : ""}
            </p>
            <p>
              Last price sync · {time(c.lastPriceSync)} IST
              <br />
              Next check · {time(c.nextRun)} IST
            </p>
            <Link to={"/admin/automatic-brand-importer?source=" + c.id}>
              Schedule, new products and manual overrides
            </Link>
          </details>
        ))}
        <h2>Proposed rule</h2>
        <div className="pi-fields">
          <PriceRule form={rule} set={set} />
        </div>
        <h2>Automatic offers</h2>
        <p>
          Use each option’s active brand list price. A verified list price above
          the selling price shows a strikethrough and savings. Expired
          comparisons disappear automatically.
        </p>
        <div className="pi-toggles">
          <label>
            <input
              type="checkbox"
              checked={rule.autoOffers}
              onChange={(e) => set("autoOffers", e.target.checked)}
            />
            Show verified brand comparisons
          </label>
          <label>
            <input
              type="checkbox"
              checked={rule.offerCollection}
              onChange={(e) => set("offerCollection", e.target.checked)}
            />
            Include in Offers
          </label>
          <label>
            Badge minimum (%)
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              value={rule.minBadge}
              onChange={(e) => set("minBadge", Number(e.target.value))}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={rule.syncPrice}
              onChange={(e) => set("syncPrice", e.target.checked)}
            />
            Automatically sync prices
          </label>
        </div>
        <p>
          Manual overrides stay protected. Pausing price sync keeps current
          prices and can prevent checkout if the supplier price changes.
        </p>
        <div className="pi-actions">
          <button onClick={() => preview("offers")}>
            Preview automatic offers
          </button>
          <button onClick={() => preview("apply")}>
            Preview price changes
          </button>
          <button
            className="quiet"
            onClick={() =>
              run(async () => {
                const res = await post("sync", { source });
                say(
                  res.count +
                    " eligible connections queued or already running.",
                );
              })
            }
          >
            {brand ? "Sync brand prices now" : "Sync all prices now"}
          </button>
          <button className="quiet" onClick={() => getHistory()}>
            View pricing history
          </button>
          {brand?.canRestorePricing && (
            <button className="quiet" onClick={() => preview("restore")}>
              Restore previous pricing
            </button>
          )}
        </div>
      </fieldset>
      {busy && <p role="status">Working…</p>}
      {message && <p role="status">{message}</p>}
      {plan && (
        <section className="pi-panel">
          <h2>
            {plan.input.action === "offers"
              ? "Offer settings only · current pricing rules retained"
              : plan.input.action === "restore"
                ? "Restore previous rule"
                : "Price preview"}
          </h2>
          <p>
            Source prices will be verified again during sync. Changing a rule
            applies it to future imports too. Check MRP, stock and supplier
            restrictions before publication.
          </p>
          {plan.rules.map((c, i) => (
            <p key={i}>
              <b>{c.brand}</b>
              <br />
              {describe(c.before)} → {describe(c.after)}
            </p>
          ))}
          <div className="pi-numbers">
            {Object.entries(labels).map(([k, label]) => (
              <div key={k}>
                <strong>{plan.totals[k]}</strong>
                {label}
              </div>
            ))}
            <div>
              <strong>{rupees(plan.averageMarkup)}</strong>Average proposed
              markup
            </div>
            <div>
              <strong>{rupees(plan.averageProfit)}</strong>Average estimated net
              profit
            </div>
          </div>
          <p>
            Estimates include only options with known costs and expenses. Mixed
            variants can appear in both increase and reduction counts.
          </p>
          <div className="pi-actions">
            <button onClick={confirm} disabled={busy}>
              {plan.input.action === "offers"
                ? source
                  ? "Apply automatic offers to this brand"
                  : "Apply Automatic Offers to All Imported Products"
                : plan.input.action === "restore"
                  ? "Confirm previous pricing rule"
                  : !source && rule.priceMode === "smart99"
                    ? "Apply Smart Pricing to All Imported Products"
                    : "Confirm pricing changes"}
            </button>
            <button className="quiet" onClick={() => download(plan.rows)}>
              Export pricing report
            </button>
          </div>
          <label>
            Show
            <select value={filter} onChange={(e) => select(e.target.value)}>
              <option value="">All products</option>
              <option value="review">Needs review</option>
              <option value="protected">Protected overrides</option>
            </select>
          </label>
          {rows.slice(0, limit).map((r) => (
            <details key={r.id}>
              <summary>
                {r.name} ·{" "}
                {r.override
                  ? "Protected"
                  : r.issues.length
                    ? "Review"
                    : r.options.length + " options"}
              </summary>
              {r.issues.map((text) => (
                <p className="issue" key={text}>
                  {text}
                </p>
              ))}
              <MrpEvidence token={token} listing={r.id} />
              {r.options.map((o, i) => (
                <article key={i}>
                  <b>
                    {[o.color, o.size].filter(Boolean).join(" ") || "Standard"}
                  </b>{" "}
                  · {rupees(o.current)} → <b>{rupees(o.proposed)}</b>
                  <p>
                    {o.comparison && (
                      <>
                        <del>
                          Brand list price {rupees(o.comparison.reference)}
                        </del>{" "}
                        <strong>{rupees(o.proposed)}</strong> ·{" "}
                        {o.comparison.percent}% off · Save{" "}
                        {rupees(o.comparison.savings)}
                        <br />
                      </>
                    )}
                    Source {rupees(o.sourcePaise)} · Markup{" "}
                    {rupees(o.baseMarkupPaise)} · Rounding{" "}
                    {rupees(o.adjustmentPaise)} · Net {rupees(o.profitPaise)}
                  </p>
                  <p>
                    Retail {o.retail ?? "—"} · MRP {o.mrp ?? "—"} · Supplier
                    cost {o.supplierCost ?? "—"}
                  </p>
                </article>
              ))}
            </details>
          ))}
          {rows.length > limit && (
            <button onClick={() => expand(limit + 20)}>
              Show more products
            </button>
          )}
        </section>
      )}
      {events && (
        <section className="pi-panel">
          <h2>Pricing history</h2>
          {events.length === 0 && <p>No more changes.</p>}
          {events.map((h) => (
            <article key={h._id}>
              <strong>{h.message}</strong> · {h.type} · {time(h.createdAt)} IST
              <p>
                {h.before?.priceMode || h.before?.price || "—"} →{" "}
                {h.after?.priceMode || h.after?.price || "—"}
              </p>
            </article>
          ))}
          {events.length && events.length % 50 === 0 ? (
            <button onClick={() => getHistory(events.at(-1)._id)}>
              Older changes
            </button>
          ) : null}
        </section>
      )}
    </section>
  );
}
