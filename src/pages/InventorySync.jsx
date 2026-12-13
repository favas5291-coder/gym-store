import { sold, inventoryPhoto, dailyRows } from "./inventoryDisplay";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { request, frequencies } from "./AutomaticBrandImporter";
import "./InventorySync.css";
const statuses = {
  "": "All products",
  in: "In stock",
  partial: "Partially available",
  out: "Out of stock",
  restocked: "Recently restocked",
  unknown: "Stock unknown",
  attention: "Needs attention",
  failed: "Verification failed or stale",
  discontinued: "Discontinued",
};
const date = (x) =>
  x
    ? new Date(x).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      })
    : "—";
const state = (r) =>
  r.discontinued ? "discontinued" : r.inventory?.state || "unknown";
const name = (r) => r.product?.name || r.source?.name || r.externalId;
const sku = (r) =>
  r.source?.sku ||
  r.source?.variants
    ?.map((v) => v.sku)
    .filter(Boolean)
    .join(", ") ||
  r.product?.sku ||
  r.externalId;
function download(rows) {
  const encode = (x) =>
    '"' +
    String(x ?? "")
      .replace(/^[\s]*[=+@-]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  const csv = [
    [
      "Product",
      "Brand",
      "SKU",
      "Status",
      "Quantity unknown",
      "Unavailable options",
      "Last verified IST",
      "Issue",
    ],
    ...rows.map((r) => [
      name(r),
      r.product?.brand,
      sku(r),
      statuses[state(r)],
      r.inventory?.quantityUnknown || !r.inventory ? "Yes" : "No",
      sold(r),
      date(r.lastVerified),
      r.verificationError || r.problem,
    ]),
  ]
    .map((line) => line.map(encode).join(","))
    .join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(["\uFEFF", csv], { type: "text/csv" }),
  );
  link.download = "gymdrobe-inventory.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
function DailyReport({ digest }) {
  const [copyStatus, setCopyStatus] = useState("");
  const report = digest?.stats?.automation;
  if (!report) {
    return <p>The daily automation report appears after the worker’s 4 AM IST check.</p>;
  }
  const windowLabel = date(report.start) + " to " + date(report.end) + " IST";
  const rows = dailyRows(report);
  async function copyReport() {
    const text = [
      "GymDrobe daily automation report",
      windowLabel,
      report.status,
      ...rows.map(({ label, value }) => label + " — " + value),
      "Generated " + date(report.generated) + " IST",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("Copied. Review the report before sharing it with your team.");
    } catch {
      setCopyStatus("Clipboard unavailable. Select and copy the report on this page.");
    }
  }
  return (
    <section className="iv-report" aria-labelledby="iv-report-title">
      <header>
        <h2 id="iv-report-title">Daily automation report</h2>
        <strong>{report.status}</strong>
      </header>
      <p>All brands · {windowLabel}</p>
      <dl>
        {rows.map(({ label, value }) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <p>Generated {date(report.generated)} IST. Counts reflect the catalogue at that time.
        Changed products and variants count once per day. Job totals include finished runs.</p>
      <div className="iv-tools">
        {report.attention > 0 && <Link to="/admin/brands/inventory?status=attention">Review products now</Link>}
        <button type="button" onClick={copyReport}>Copy for email or WhatsApp</button>
      </div>
      {copyStatus && <p role="status">{copyStatus}</p>}
    </section>
  );
}
export default function InventorySync() {
  const { token } = useAuth();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [version, reload] = useState(0);
  const path = "/inventory?" + params;
  const filter = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p);
    setData(null);
  };
  useEffect(() => {
    const ctrl = new AbortController();
    let timer;
    async function fetchPage() {
      try {
        const result = await request(token, path, "GET", null, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setData(result);
        if (result.running.length) timer = setTimeout(fetchPage, 7000);
      } catch (e) {
        if (!ctrl.signal.aborted) setNotice(e.message);
      }
    }
    fetchPage();
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [token, path, version]);
  async function run(fn) {
    setBusy(true);
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  }
  function check(action, source, interval) {
    run(async () => {
      const result = await request(token, "/inventory", "POST", {
        action,
        source,
        interval,
      });
      setNotice(
        action === "schedule"
          ? "Schedule saved."
          : result.count
            ? "Brand checks queued or already in progress."
            : "No eligible connections. Resume stock sync first.",
      );
      reload((n) => n + 1);
    });
  }
  function more(all) {
    run(async () => {
      const rows = [...data.rows];
      let next = data.more;
      while (next) {
        const d = await request(token, path + "&after=" + rows.at(-1)._id);
        rows.push(...d.rows);
        next = d.more;
        if (!all) break;
      }
      if (all) download(rows);
      else setData({ ...data, rows, more: next });
    });
  }
  const sources = data?.sources || [],
    stats = data?.stats;
  const suppliers = new Map(sources.map((s) => [s.supplier, s.supplierName]));
  const selected = (k) => params.get(k) || "";
  return (
    <section className="gd-inventory page">
      <Link to="/admin/brands">← Brands</Link>
      <header>
        <div>
          <h1>Inventory Sync</h1>
          <p>All times in IST · Daily checks at 3 AM</p>
          <p>
            Supplier availability includes review drafts. Only validated
            listings can be purchased.
          </p>
        </div>
        <button disabled={busy} onClick={() => check("all")}>
          Sync all brands now
        </button>
      </header>
      {notice && <p role="status">{notice}</p>}
      {!data && !notice && <p>Loading stock…</p>}
      {data && (
        <>
          <DailyReport digest={data.report} />
          <h2>Current inventory</h2>
          <div className="iv-summary">
            {Object.entries({
              brands: "Connected brands",
              products: "Monitored products",
              in: "In stock",
              partial: "Partially available",
              out: "Out of stock",
              sold: "Sold-out variants",
              restocked: "Restocked · 24h",
              unknown: "Stock unknown",
              errors: "Product errors",
              failed: "Failed jobs · 24h",
            }).map(([k, label]) => (
              <div key={k}>
                <strong>{stats[k]}</strong>
                {label}
              </div>
            ))}
          </div>
          <details>
            <summary>Report delivery &amp; stock history</summary>
            <p>
              Past 24 hours · {stats.checked} brands checked · {stats.newlyOut}{" "}
              sold out · {stats.restocked} restocked
            </p>
            <p>
              Email ·{" "}
              {data.report
                ? data.report._id + " · " + data.report.status
                : "No report yet"}
            </p>
            {data.history.map((h) => (
              <p key={h._id}>
                <b>{h.type.replaceAll("-", " ")}</b> ·{" "}
                {sources.find((c) => c._id === h.connection)?.name} ·{" "}
                {date(h.createdAt)}
                <br />
                {h.message}
              </p>
            ))}
          </details>
          {!sources.length && (
            <Link to="/admin/automatic-brand-importer">Connect a brand</Link>
          )}
          {sources
            .filter((c) => !selected("source") || c._id === selected("source"))
            .map((c) => {
              const job = data.running.find((j) => j.connection === c._id);
              return (
                <details
                  key={c._id}
                  open={sources.length === 1 || !!selected("source")}
                >
                  <summary>
                    {c.name} ·{" "}
                    {c.paused
                      ? "Connection paused"
                      : job
                        ? job.status + " · " + job.discovered + " found"
                        : c.stale
                          ? "Needs verification"
                          : c.interval && c.syncStock
                            ? "Scheduled"
                            : "Manual"}
                  </summary>
                  <p>
                    Last stock sync · {date(c.lastStockSync)}
                    <br />
                    Next check · {date(c.nextRun || job?.due)}
                  </p>
                  {c.lastError && <p role="alert">{c.lastError}</p>}
                  <div className="iv-tools">
                    <select
                      aria-label={"Frequency for " + c.name}
                      value={c.interval}
                      disabled={busy || c.paused}
                      onChange={(e) =>
                        check("schedule", c._id, Number(e.target.value))
                      }
                    >
                      {frequencies.map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                    <button
                      disabled={busy || c.paused}
                      onClick={() =>
                        check(
                          "schedule",
                          c._id,
                          c.interval && c.syncStock ? 0 : 1440,
                        )
                      }
                    >
                      {c.interval && c.syncStock
                        ? "Pause scheduled checks"
                        : "Enable auto sync"}
                    </button>
                    <button
                      disabled={busy || c.paused}
                      onClick={() => check("sync", c._id)}
                    >
                      Sync this brand
                    </button>
                    <button
                      disabled={busy || c.paused}
                      onClick={() => check("retry", c._id)}
                    >
                      Retry failed checks
                    </button>
                    <Link
                      to={"/admin/automatic-brand-importer?source=" + c._id}
                    >
                      Connection settings
                    </Link>
                  </div>
                </details>
              );
            })}
          <header>
            <h2>Product availability</h2>
            <button disabled={busy} onClick={() => more(true)}>
              Export inventory report
            </button>
          </header>
          <div className="iv-tools">
            {Object.entries({
              status: statuses,
              source: {
                "": "All brands",
                ...Object.fromEntries(sources.map((c) => [c._id, c.name])),
              },
              supplier: {
                "": "All suppliers",
                ...Object.fromEntries(suppliers),
              },
            }).map(([k, options]) => (
              <select
                key={k}
                disabled={busy}
                aria-label={k}
                value={selected(k)}
                onChange={(e) => filter(k, e.target.value)}
              >
                {Object.entries(options).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            ))}
          </div>
          <p>
            Rechecking a product queues its brand feed. Stale values show the
            last known stock.
          </p>
          {!data.rows.length && <p>No matching products.</p>}
          {data.rows.map((r) => {
            const c = sources.find((c) => c._id === r.connection);
            const image = inventoryPhoto(r, c);
            return (
              <article key={r._id}>
                <div>
                  {image && (
                    <img
                      src={image}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      alt=""
                    />
                  )}
                </div>
                <div>
                  <b>{name(r)}</b>
                  <p>
                    {r.product?.brand || c?.name} · {sku(r)}
                  </p>
                  <strong>{statuses[state(r)]}</strong>
                  {r.inventory?.quantityUnknown && " · Quantity unknown"}
                  {c?.stale && " · Stale"}
                  {r.inventory?.previous &&
                    " · Previously " + statuses[r.inventory.previous]}
                  {sold(r) && <p>Unavailable · {sold(r)}</p>}
                  <p>
                    Verified · {date(r.lastVerified)}
                    {r.inventory?.soldAt && (
                      <>
                        <br />
                        Sold out · {date(r.inventory.soldAt)}
                      </>
                    )}
                  </p>
                  {(r.verificationError || r.problem) && (
                    <p role="alert">{r.verificationError || r.problem}</p>
                  )}
                  <div className="iv-tools">
                    <button
                      disabled={busy}
                      onClick={() => check("sync", r.connection)}
                    >
                      Recheck stock
                    </button>
                    {r.canonical?.startsWith("https://") && (
                      <a href={r.canonical} target="_blank" rel="noreferrer">
                        Original product ↗
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
          {data.more && (
            <button disabled={busy} onClick={() => more(false)}>
              Load more
            </button>
          )}
        </>
      )}
    </section>
  );
}
