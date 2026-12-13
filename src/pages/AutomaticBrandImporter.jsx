import ImportRepair from "../components/ImportRepair";
import PriceRule from "../components/PriceRule";
import { priceMethods } from "../utils/smartPrice";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { getSuppliers } from "../services/supplierApi";
import "./AutomaticBrandImporter.css";

const api = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");
const initial = {
  website: "",
  feed: "",
  supplier: "",
  brand: "",
  markup: 10,
  priceMode: "smart99",
  fixedAmount: 99,
  pricingBasis: "retail",
  rounding: "paise",
  interval: 1440,
  autoPublish: true,
  mrpRequired: true,
  syncStock: true,
  syncPrice: true,
  importNew: true,
  currency: "",
};
const settings = [
  ["dispatchConfirmed", "Supplier confirms dispatch of available stock"],
  ["autoPublish", "Publish validated products"],
  ["syncStock", "Sync stock"],
  ["syncPrice", "Sync prices"],
  ["importNew", "Import new products"],
];
const money = (amount) =>
  amount == null
    ? "Unknown"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
      }).format(amount / 100);
const date = (value) => (value ? new Date(value).toLocaleString() : "—");
export const frequencies = [
  [0, "Manual or signed webhook"],
  [5, "Every 5 minutes"],
  [15, "Every 15 minutes"],
  [30, "Every 30 minutes"],
  [60, "Hourly"],
  [360, "Every 6 hours"],
  [720, "Every 12 hours"],
  [1440, "Daily · 3 AM IST"],
];
export async function request(token, path = "", method = "GET", body, signal) {
  const res = await fetch(api + "/admin/partner-imports" + path, {
    method,
    signal,
    headers: {
      Authorization: "Bearer " + token,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.message || "Could not reach the importer.");
  return data;
}
function CategoryMapping({ form, set }) {
  const [draft, update] = useState(() =>
    Object.entries(form.categoryMap || {})
      .map(([key, value]) => key + " = " + value)
      .join("\n"),
  );
  return (
    <label>
      Category mapping (one source = GymDrobe category per line)
      <textarea
        value={draft}
        onChange={(event) => {
          const input = event.currentTarget;
          update(input.value);
          const pairs = input.value
            .split(/\n/)
            .filter((line) => line.trim())
            .map((line) => line.split("=").map((value) => value.trim()));
          const valid = pairs.every(
            (pair) => pair.length === 2 && pair.every(Boolean),
          );
          input.setCustomValidity(
            valid ? "" : "Use one source = GymDrobe category per line.",
          );
          if (valid) set("categoryMap", Object.fromEntries(pairs));
        }}
      />
    </label>
  );
}
function Policy({ form, set }) {
  return (
    <>
      <div className="pi-fields">
        {form.id ? (
          <Link to={"/admin/brands/pricing?source=" + form.id}>
            Preview and change pricing
          </Link>
        ) : (
          <PriceRule form={form} set={set} />
        )}
        <label>
          Synchronization
          <select
            value={form.interval}
            onChange={(e) => set("interval", Number(e.target.value))}
          >
            {frequencies.map(([n, label]) => (
              <option key={n} value={n}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {form.id && (
          <label>
            Source currency
            <select
              value={form.currency}
              onChange={(e) => set("currency", e.target.value)}
            >
              <option value="">Read from product</option>
              <option value="INR">Partner confirms INR</option>
            </select>
          </label>
        )}
      </div>
      <label>
        GymDrobe category for uncategorized products
        <input
          maxLength={100}
          value={form.defaultCategory || ""}
          onChange={(e) => set("defaultCategory", e.target.value)}
        />
      </label>
      <CategoryMapping form={form} set={set} />
      <div className="pi-toggles">
        {settings
          .filter(([k]) =>
            form.id
              ? k !== "syncPrice"
              : !["autoPublish", "dispatchConfirmed"].includes(k),
          )
          .map(([k, label]) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={!!form[k]}
                onChange={(e) => set(k, e.target.checked)}
              />
              {label}
            </label>
          ))}
      </div>
    </>
  );
}
function ConnectionForm({ token, onCreated, run, busy, suppliers, sources }) {
  const [form, update] = useState(initial);
  const [setup, setSetup] = useState(false);
  const known = sources.filter((source) => {
    try {
      return source.origin === new URL(form.website).origin;
    } catch {
      return false;
    }
  });
  const existing = known.find((source) =>
    setup ? source.supplier === form.supplier : known.length === 1,
  );
  const openManagement = existing && !existing.autoPublish;

  const set = (k, v) => update((f) => ({ ...f, [k]: v }));
  return (
    <form
      className="pi-panel"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          if (openManagement) {
            await onCreated(existing.id);
            update(initial);
            setSetup(false);
            return;
          }
          const res = await request(token, "", "POST", {
            ...(setup ? form : { website: form.website }),
          });
          if (res.setupRequired) {
            setSetup(res.message);
            return;
          }
          setSetup(false);
          update(initial);
          await onCreated(res.source.id);
        });
      }}
    >
      <label>
        Official brand website
        <input
          required
          type="url"
          value={form.website}
          onChange={(e) => {
            // Never reuse credentials or a supplier confirmation on another site.
            update({ ...initial, website: e.target.value });
            setSetup(false);
          }}
          placeholder="https://coitonic.com"
        />
      </label>
      {setup && (
        <>
          <h2>Set up this brand once</h2>
          <p role="status">{setup}</p>
          <label>
            Supplier
            <select
              required
              aria-label="Supplier"
              value={form.supplier}
              onChange={(e) => set("supplier", e.target.value)}
            >
              <option value="" disabled>
                Choose a supplier
              </option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.status}
                </option>
              ))}
            </select>
          </label>
          <Link to="/admin/suppliers">Manage or create a supplier</Link>
          <div className="pi-terms">
            <p>
              Smart ₹99 pricing and daily stock checks are on by default.
              Confirm only the terms your supplier has approved.
            </p>
            <label className="pub-check">
              <input
                type="checkbox"
                checked={form.currency === "INR"}
                onChange={(e) => set("currency", e.target.checked ? "INR" : "")}
              />
              Supplier prices are in Indian rupees
            </label>
            <label className="pub-check">
              <input
                type="checkbox"
                checked={!!form.dispatchConfirmed}
                onChange={(e) =>
                  update({
                    ...form,
                    dispatchConfirmed: e.target.checked,
                    statusSales: false,
                  })
                }
              />
              Supplier confirms direct dispatch
            </label>
            {form.dispatchConfirmed && (
              <label className="pub-check">
                <input
                  type="checkbox"
                  checked={!!form.statusSales}
                  onChange={(e) => set("statusSales", e.target.checked)}
                />
                Shopify supplier guarantees one unit per available variant when
                counts are hidden
              </label>
            )}
            <label className="pub-check">
              <input
                type="checkbox"
                checked={form.autoPublish}
                onChange={(e) => set("autoPublish", e.target.checked)}
              />
              Publish validated products now and on future imports
            </label>
          </div>
          <details>
            <summary>Integration and pricing settings</summary>
            <label>
              Authorized feed URL
              <input
                type="url"
                value={form.feed}
                onChange={(e) => set("feed", e.target.value)}
              />
            </label>
            <label>
              Brand name override
              <input
                value={form.brand}
                onChange={(e) => set("brand", e.target.value)}
              />
            </label>
            <label>
              Supplier reservation API (optional)
              <input
                type="url"
                value={form.reservationUrl || ""}
                onChange={(e) => set("reservationUrl", e.target.value)}
              />
            </label>
            <label>
              Partner Authorization header
              <input
                type="password"
                autoComplete="off"
                value={form.credential || ""}
                onChange={(e) => set("credential", e.target.value)}
              />
            </label>
            <Policy form={form} set={set} />
          </details>
        </>
      )}
      <button disabled={busy}>
        {openManagement
          ? "Manage connected brand"
          : setup && !form.autoPublish
            ? "Import for review"
            : "Import & Publish All Eligible Products"}
      </button>
    </form>
  );
}
function Edit({ source, save }) {
  const [form, update] = useState(source);
  const set = (k, v) => update((f) => ({ ...f, [k]: v }));
  return (
    <details>
      <summary>Connection settings</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(form);
        }}
      >
        <label>
          Authorized feed URL
          <input
            type="url"
            value={form.feed || ""}
            onChange={(e) => set("feed", e.target.value)}
          />
        </label>
        <Policy form={form} set={set} />
        <label>
          Supplier reservation API
          <input
            type="url"
            value={form.reservationUrl || ""}
            onChange={(e) => set("reservationUrl", e.target.value)}
          />
        </label>
        <label>
          Replace API authorization
          <input
            type="password"
            autoComplete="off"
            value={form.credential || ""}
            onChange={(e) => set("credential", e.target.value)}
          />
        </label>
        <label>
          Partner webhook signing secret
          <input
            type="password"
            minLength={32}
            autoComplete="off"
            value={form.webhookKey || ""}
            onChange={(e) => set("webhookKey", e.target.value)}
          />
        </label>
        <button>Save settings</button>
      </form>
    </details>
  );
}
function FailedProducts({ token, id, run }) {
  const [rows, setRows] = useState([]);
  const [more, setMore] = useState(false);
  async function load(after) {
    const data = await request(
      token,
      "/" + id + "/failures" + (after ? "?after=" + after : ""),
    );
    setRows((previous) => (after ? [...previous, ...data.rows] : data.rows));
    setMore(data.rows.length === 50);
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) run(() => load());
      }}
    >
      <summary>Inspect failures</summary>
      {rows.map((row) => (
        <p key={row._id}>{row.message}</p>
      ))}
      {more && (
        <button onClick={() => run(() => load(rows.at(-1)._id))}>
          More failures
        </button>
      )}
    </details>
  );
}
function Products({ token, id, run, refresh }) {
  const [rows, setRows] = useState([]),
    [more, setMore] = useState(false);
  async function load(after) {
    const data = await request(
      token,
      "/" + id + "/products" + (after ? "?after=" + after : ""),
    );
    setRows((old) => (after ? [...old, ...data.rows] : data.rows));
    setMore(data.rows.length === 50);
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open && !rows.length) run(() => load());
      }}
    >
      <summary>Imported products and overrides</summary>
      {rows.map((row) => (
        <form
          key={row._id}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const expenses = Object.fromEntries(
              ["supplierCost", "gatewayCharges", "shipping", "tax"].map((k) => [
                k,
                data.get(k) || null,
              ]),
            );
            run(async () => {
              await request(token, "/" + id + "/products/" + row._id, "PATCH", {
                price: data.get("price") || null,
                expenses,
              });
              await load();
              await refresh();
            });
          }}
        >
          <h3>{row.source?.name}</h3>
          {row.product && !row.problem && (
            <Link to={"/product/" + row.product}>Open product</Link>
          )}
          {row.problem && <p>Needs review · {row.problem}</p>}
          <p>
            Selling price{" "}
            {money(
              row.applied?.fields?.price == null
                ? null
                : row.applied.fields.price * 100,
            )}{" "}
            · Estimated net {money(row.estimatedProfitPaise)}
          </p>
          <div className="pi-fields">
            {[
              ["price", "Selling price override"],
              ["supplierCost", "Supplier cost"],
              ["gatewayCharges", "Gateway charges"],
              ["shipping", "Shipping expense"],
              ["tax", "Tax expense"],
            ].map(([k, label]) => (
              <label key={k}>
                {label} (₹)
                <input
                  name={k}
                  type="number"
                  min="0"
                  step=".01"
                  defaultValue={
                    k === "price"
                      ? row.overrides?.price
                      : row.overrides?.expenses?.[k]
                  }
                />
              </label>
            ))}
          </div>
          <button>Save product settings</button>
        </form>
      ))}
      {more && (
        <button onClick={() => run(() => load(rows.at(-1)._id))}>
          Load more products
        </button>
      )}
    </details>
  );
}
export default function AutomaticBrandImporter() {
  const { token, user } = useAuth();
  const [params, setParams] = useSearchParams();
  const selectedSource = params.get("source");
  const [adding, setAdding] = useState(false),
    [sources, setSources] = useState([]),
    [suppliers, setSuppliers] = useState([]),
    [id, setId] = useState(""),
    [detail, setDetail] = useState(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [report, setReport] = useState(null);
  const list = useCallback(async () => {
    const data = await request(token);
    setSources(data.sources);
    return data.sources;
  }, [token]);
  useEffect(() => {
    let active = true;
    Promise.all([list(), getSuppliers(token, { limit: 100 })])
      .then(([brands, s]) => {
        if (active) {
          setSuppliers(s.suppliers);
          setId(
            brands.find((b) => b.id === selectedSource)?.id ||
              brands[0]?.id ||
              "",
          );
        }
      })
      .catch((e) => {
        if (active) setMessage(e.message);
      });
    return () => {
      active = false;
    };
  }, [list, token, selectedSource]);
  const refresh = useCallback(
    async (signal) => {
      if (!id) return;
      const data = await request(token, "/" + id, "GET", null, signal);
      if (!signal?.aborted) setDetail(data);
    },
    [token, id],
  );
  useEffect(() => {
    const c = new AbortController();
    setDetail(null);
    setReport(null);
    let timer;
    async function poll() {
      try {
        await refresh(c.signal);
      } catch (e) {
        if (!c.signal.aborted) setMessage(e.message);
      }
      if (!c.signal.aborted) timer = setTimeout(poll, 4000);
    }
    poll();
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [refresh]);
  async function run(fn) {
    setMessage("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  const source = detail?.source;
  function action(name) {
    run(async () => {
      await request(token, "/" + id + "/action", "POST", { action: name });
      await refresh();
    });
  }
  return (
    <div className="pi-page pi-importer">
      <Link to="/admin">← Admin dashboard</Link>
      <h1>Import brand products</h1>

      {message && <p role="alert">{message}</p>}
      <details
        className="pi-add"
        open={adding || !sources.length}
        onToggle={(e) => {
          if (sources.length) setAdding(e.currentTarget.open);
        }}
      >
        <summary>Add a new brand</summary>
        <ConnectionForm
          {...{ token, run, busy, suppliers, sources }}
          onCreated={async (selected) => {
            setAdding(false);
            await list();
            setParams({ source: selected }, { replace: true });
            if (id === selected) await refresh();
          }}
        />
      </details>
      {!!sources.length && (
        <section className="pi-panel">
          <label>
            Connected brand
            <select
              disabled={busy}
              value={id}
              onChange={(e) =>
                setParams({ source: e.target.value }, { replace: true })
              }
            >
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {source && source.id === id && (
            <>
              <ImportRepair
                key={"repair-" + source.id + "-" + source.revision}
                {...{
                  source,
                  request,
                  token,
                  refresh,
                  busy,
                  run,
                  detail,
                  user,
                }}
              />
              <details id="advanced">
                <summary>Advanced settings</summary>
                {source.logoCandidate && (
                  <div>
                    <img
                      width="130"
                      height="52"
                      style={{ objectFit: "contain" }}
                      alt={source.name + " logo candidate"}
                      src={
                        "data:" +
                        source.logoCandidate.mime +
                        ";base64," +
                        source.logoCandidate.base64
                      }
                    />
                    <button
                      onClick={() =>
                        run(async () => {
                          await request(
                            token,
                            "/" + id + "/approve-logo",
                            "POST",
                            {},
                          );
                          setMessage("Brand logo approved.");
                        })
                      }
                    >
                      Approve logo
                    </button>
                  </div>
                )}
                <p>
                  {source.origin} · {source.platform || "Detecting platform"} ·{" "}
                  {source.paused
                    ? "Paused"
                    : source.lastError ||
                      (source.stale ? "Awaiting fresh inventory" : "Connected")}
                </p>
                {detail.total > 0 && !detail.counts.active && (
                  <p role="status">
                    No active listings. Review the checks for this brand before
                    importing again.
                  </p>
                )}
                <div className="pi-numbers">
                  {[
                    [detail.total, "Imported"],
                    [detail.counts.active, "Active"],
                    [detail.review ?? "—", "Needs review"],
                    [detail.counts.outOfStock, "Out of stock"],
                    [detail.failures, "Failed products"],
                    [
                      money(
                        detail.counts.knownProfitListings
                          ? detail.counts.projectedInventoryProfitPaise
                          : null,
                      ),
                      "Estimated profit on inventory with known costs",
                    ],
                    [
                      (detail.counts.knownProfitListings || 0) +
                        " / " +
                        detail.counts.active,
                      "Active listings with known costs",
                    ],
                    [
                      source.priceMode === "percentage"
                        ? source.markup + "%"
                        : priceMethods[source.priceMode],
                      "Pricing method",
                    ],
                  ].map(([v, k]) => (
                    <div key={k}>
                      <strong>{v}</strong>
                      {k}
                    </div>
                  ))}
                </div>

                <p>
                  Last successful stock sync {date(source.lastStockSync)}
                  <br />
                  Last successful price sync {date(source.lastPriceSync)}
                  <br />
                  Next scheduled sync {date(source.nextRun)}
                </p>
                <div className="pi-actions">
                  {[
                    ["import", "Reimport connected brand"],
                    ["sync", "Sync now"],
                    [
                      source.paused ? "resume" : "pause",
                      source.paused ? "Resume" : "Pause",
                    ],
                    ["retry", "Retry failures"],
                    ["cancel", "Cancel job"],
                  ].map(([k, label]) => (
                    <button key={k} disabled={busy} onClick={() => action(k)}>
                      {label}
                    </button>
                  ))}
                </div>
                <Edit
                  key={id + "-" + source.revision}
                  source={source}
                  save={(form) =>
                    run(async () => {
                      await request(token, "/" + id, "PATCH", form);
                      await refresh();
                    })
                  }
                />
              </details>
              <details>
                <summary>Import history</summary>
                {detail.jobs.map((j) => {
                  return (
                    <article key={j._id}>
                      {j.mode === "prepare" && <p>Private catalogue check</p>}
                      <strong>
                        {j.status === "partial"
                          ? "Partial import"
                          : j.status === "connection-required"
                            ? "Supplier connection required"
                            : j.status}{" "}
                        · {date(j.createdAt)}
                      </strong>
                      <progress
                        value={
                          j.active && j.expected == null
                            ? undefined
                            : j.discovered
                        }
                        max={Math.max(j.expected ?? j.discovered, 1)}
                        aria-label="Processed discovered products"
                      />
                      <p>
                        {j.discovered} unique products found ·{" "}
                        {j.expected == null
                          ? "Brand total unavailable"
                          : "Source total " + j.expected}{" "}
                        · {j.published} newly published · {j.updated} updated ·{" "}
                        {j.skipped} already listed ·{" "}
                        {j.repaired != null && j.repaired + " recovered · "}
                        {j.review || 0} needing review · {j.failed} failed
                      </p>
                      {j.scanError && (
                        <p>
                          {j.scanError}{" "}
                          {j.active
                            ? "The worker will retry automatically."
                            : "Update the feed or credentials in Connection settings."}
                        </p>
                      )}
                      {j.issues.map((e, i) => (
                        <div key={i}>{e}</div>
                      ))}
                    </article>
                  );
                })}
                {!!detail.failures && (
                  <FailedProducts key={id} {...{ token, id, run }} />
                )}
              </details>
              <Products key={id} {...{ token, id, run, refresh }} />
              <details>
                <summary>Reports and alerts</summary>
                <div className="pi-actions">
                  {["daily", "weekly"].map((p) => (
                    <button
                      key={p}
                      onClick={() =>
                        run(async () =>
                          setReport(
                            await request(
                              token,
                              "/" + id + "/report?period=" + p,
                            ),
                          ),
                        )
                      }
                    >
                      {p} report
                    </button>
                  ))}
                </div>
                {report && (
                  <p>
                    Since {date(report.since)} ·{" "}
                    {report.counts
                      .map((r) => r._id + " " + r.count)
                      .join(", ") || "No changes"}
                  </p>
                )}
                {detail.events.map((e) => (
                  <article key={e._id}>
                    {date(e.createdAt)} · {e.type} · {e.message}{" "}
                    {source.paused &&
                      ["imported", "updated"].includes(e.type) && (
                        <button
                          onClick={() =>
                            run(async () => {
                              await request(
                                token,
                                "/" + id + "/rollback/" + e._id,
                                "POST",
                                {},
                              );
                              await refresh();
                            })
                          }
                        >
                          Roll back change
                        </button>
                      )}
                  </article>
                ))}
              </details>
              {source.paused && (
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        "Unpublish all products from this connection?",
                      )
                    )
                      run(async () => {
                        await request(
                          token,
                          "/" + id + "/unpublish",
                          "POST",
                          {},
                        );
                        await refresh();
                      });
                  }}
                >
                  Unpublish all imported products
                </button>
              )}
            </>
          )}
        </section>
      )}
      <nav aria-label="Brand tools">
        <Link to="/admin/brands/inventory">Inventory Sync</Link> ·{" "}
        <Link to="/admin/brands/pricing">Pricing Automation</Link>
      </nav>
    </div>
  );
}
