import ImportBatches from "./ImportBatches";
import PrivateCatalogue from "../components/PrivateCatalogue";
import { connectionChanges, verificationView } from "../utils/importVerification";
import { importProblems, listingProgress } from "../utils/brandPublication";
import ImportRepair, { ActivationCounts } from "../components/ImportRepair";
import MarketplaceActivity from "../components/MarketplaceActivity.jsx";
import PriceRule from "../components/PriceRule";
import { priceMethods } from "../utils/smartPrice";
import { useCallback, useEffect, useRef, useState } from "react";
import { updateProgress } from "../utils/scanProgress";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { getSuppliers } from "../services/supplierApi";
import "./AutomaticBrandImporter.css";
import "./BrandSetup.css";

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
  interval: 5,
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
// Keep the initial setup across navigation in this tab. Never persist credentials,
// feed URLs, typed authorization headers or a supplier's commercial approvals.
function draftKey(user) {
  const id = user?._id || user?.id;
  return id ? "gymdrobe-brand-setup-" + id : "";
}

function originFor(website) {
  try {
    const value = website.trim();
    const url = new URL(/^[a-z]+:/i.test(value) ? value : "https://" + value);
    return url.protocol === "https:" &&
      url.hostname.includes(".") &&
      !url.username &&
      !url.password
      ? url.origin
      : "";
  } catch {
    return "";
  }
}

function draftFields(form) {
  const fields = {};
  for (const name of [
    "supplier",
    "priceMode",
    "pricingBasis",
    "brand",
    "autoPublish",
    "syncPrice",
    "syncStock",
    "importNew",
    "interval",
    "markup",
    "fixedAmount",
    "rounding",
    "defaultCategory",
    "categoryMap",
  ]) {
    if (Object.hasOwn(form, name)) fields[name] = form[name];
  }
  return fields;
}

function readDraft(key) {
  const empty = { form: initial, setup: false };
  try {
    const draft = key && JSON.parse(sessionStorage.getItem(key));
    if (!draft || !originFor(draft.website) || !(draft.expires > Date.now()))
      return empty;
    return {
      form: {
        ...initial,
        ...draftFields(draft.fields),
        website: originFor(draft.website),
      },
      setup: !!draft.setup,
      reconnect: !!draft.reconnect,
    };
  } catch {
    return empty;
  }
}

function ConnectionForm({ token, onCreated, run, busy, sources, user }) {
  const key = draftKey(user);
  const [draft] = useState(() => readDraft(key));
  const [form, update] = useState(draft.form);
  const [grant, setGrant] = useState(null);
  const [setup, setSetup] = useState(draft.setup);
  const [reconnect, setReconnect] = useState(draft.reconnect);
  const [suppliers, setSuppliers] = useState([]);
  const [supplierError, setSupplierError] = useState("");
  const [loading, setLoading] = useState(false);
  const origin = originFor(form.website);
  const [privateDraft, setPrivateDraft] = useState(null);
  const [viewJob, setViewJob] = useState(null);
  const website = useRef(null);
  const fillWebsite = (value) => {
    setGrant(null);
    update({ ...initial, website: value.trim() });
    setSetup(false);
    setReconnect(false);
    setPrivateDraft(null);
  };

  useEffect(() => {
    if (!key) return;
    try {
      if (!origin) {
        sessionStorage.removeItem(key);
        return;
      }
      sessionStorage.setItem(
        key,
        JSON.stringify({
          website: origin,
          setup,
          fields: draftFields(form),
          reconnect: !!(
            reconnect ||
            form.feed ||
            form.credential ||
            form.reservationUrl
          ),
          expires: Date.now() + 24 * 60 * 60 * 1000,
        }),
      );
    } catch {
      // Private browsing can disable tab storage. Setup still works in memory.
    }
  }, [form, origin, key, setup, reconnect]);

  // Existing connections can open without loading or waiting for the supplier list.
  useEffect(() => {
    if (!setup) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      setLoading(true);
      setSupplierError("");
      try {
        const choices = new Map();
        for (let page = 1; !signal.aborted; page++) {
          const result = await getSuppliers(token, {
            page,
            limit: 100,
            signal,
          });
          if (signal.aborted) return;
          for (const supplier of result.suppliers)
            choices.set(supplier.id, supplier);
          if (page >= result.pages || !result.suppliers.length) break;
        }
        setSuppliers([...choices.values()]);
      } catch (error) {
        if (!signal.aborted) setSupplierError(error.message);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [setup, token]);

  const known = sources.filter((source) => source.origin === origin);
  const existing = known.find((source) =>
    setup ? source.supplier === form.supplier : known.length === 1,
  );
  const canApprove = setup && !existing && form.supplier && form.currency === "INR" &&
    form.dispatchConfirmed && form.autoPublish && form.mrpRequired && form.syncPrice &&
    form.syncStock && form.importNew && form.interval > 0;
  const publishOnImport = Boolean(canApprove && grant === form);
  const automatic = existing?.autoPublish && existing.releaseWhenReady &&
    !existing.awaitingPublication && existing.contentApproved;
  const openManagement = existing && (existing.paused || !existing.autoPublish);
  const set = (k, v) => update((f) => ({ ...f, [k]: v }));
  return (
    <>
    <PrivateCatalogue {...{ token, request, run, busy, viewJob }} onConnect={(value) => {
      const url = originFor(value);
      if (!busy && url) {
        fillWebsite(url);
        // A completed private upload should not be enqueued again as a URL import.
        setSetup(true);
        website.current?.focus();
      }
    }} />
    <form
      className="pi-panel pi-brand-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        run(async () => {
          if (!origin) throw Error("Enter the brand’s official HTTPS website.");
          if (
            setup &&
            !existing &&
            !suppliers.some((s) => s.id === form.supplier)
          ) {
            throw Error("Select the supplier for this website.");
          }
          const result = openManagement
            ? { source: existing }
            : await request(token, "", "POST", {
                ...(setup ? form : {}),
                importOnly: !publishOnImport,
                ...(publishOnImport ? { publishOnImport:true, confirmContent:true } : {}),
                website: origin,
              });
          if (result.setupRequired) {
            setSetup(true);
            // The server must confirm that there is no supplier. A short or
            // outdated list here cannot authorise a second import path.
            if (!setup && result.canStage === true) {
              const value = form.website.trim();
              const entry = new URL(/^[a-z]+:/i.test(value) ? value : "https://" + value);
              const { results } = await request(token, "/drafts", "POST", {
                urls: [entry.origin + entry.pathname + entry.search],
              });
              const draft = results?.[0];
              if (!draft?.id || draft.origin !== origin) throw Error("Check private drafts for this website.");
              setPrivateDraft(draft);
            }
            return;
          }
          try {
            if (key) sessionStorage.removeItem(key);
          } catch {
            // Storage restrictions do not affect the backend job.
          }
          onCreated(result.source);
        });
      }}
    >
      <label>
        Official brand website
        <input
          required
          type="text"
          inputMode="url"
          autoCapitalize="none"
          spellCheck="false"
          autoComplete="url"
          ref={website}
          value={form.website}
          disabled={busy}
          onChange={(e) => {
            // Never reuse credentials or a supplier confirmation on another site.
            fillWebsite(e.target.value);
          }}
          placeholder="https://coitonic.com"
        />
      </label>
      {privateDraft && <div className="pi-terms">
        <p role="status">{privateDraft.queued ? "Private import queued." : "Private import already running."}
          {" "}You can close this page. Supplier setup is only needed before publication.</p>
        <button type="button" className="pub-secondary" onClick={() => setViewJob({ id:privateDraft.id })}>
          View draft progress
        </button>
      </div>}
      {setup && (
        <>
          <label>
            Supplier
            <select
              required
              aria-label="Supplier"
              disabled={busy || loading}
              value={form.supplier}
              onChange={(e) => {
                update({
                  ...initial,
                  website: form.website,
                  supplier: e.target.value,
                });
                setReconnect(false);
              }}
            >
              <option value="" disabled>
                {loading ? "Loading suppliers…" : "Choose a supplier"}
              </option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.status}
                </option>
              ))}
            </select>
          </label>
          {supplierError && <p role="alert">{supplierError}</p>}
          <Link to="/admin/suppliers">Manage or add a supplier</Link>
          {form.supplier && !existing && (
            <>
              <div className="pi-terms">
                <p>
                  Confirm the terms your supplier has approved for this brand.
                </p>
                <label className="pub-check">
                  <input
                    type="checkbox"
                    checked={form.currency === "INR"}
                    onChange={(e) =>
                      set("currency", e.target.checked ? "INR" : "")
                    }
                  />
                  Prices are in Indian rupees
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
                  Supplier ships directly to customers
                </label>
                {form.dispatchConfirmed && (
                  <label className="pub-check">
                    <input
                      type="checkbox"
                      checked={!!form.statusSales}
                      onChange={(e) => set("statusSales", e.target.checked)}
                    />
                    Shopify supplier guarantees one unit per available option
                    when quantities are hidden
                  </label>
                )}
              </div>
              {canApprove && <label className="pub-check">
                <input type="checkbox" checked={publishOnImport}
                  onChange={e => setGrant(e.target.checked ? form : null)} />
                I confirm permission to list this brand and use its content. Publish eligible
                products now and on future syncs. Show approved previews while price or stock is pending.
              </label>}
              {!publishOnImport && <p>
                This import stays private until approved. To publish on import, confirm INR,
                direct dispatch and listing rights with automatic publishing enabled.
              </p>}
              {reconnect && (
                <p role="alert">
                  Re-enter any private supplier links or credentials in Advanced
                  Settings before continuing.
                </p>
              )}
              <details key={form.supplier} open={reconnect || undefined}>
                <summary>Advanced Settings</summary>
                <label className="pub-check">
                  <input
                    type="checkbox"
                    checked={form.autoPublish}
                    onChange={(e) => set("autoPublish", e.target.checked)}
                  />
                  Publish validated products automatically after first approval
                </label>
                <label>
                  Authorized feed URL
                  <small>
                    BigCommerce stores can use a brand-hosted Catalog V3 feed.
                  </small>
                  <input
                    aria-label="Authorized feed URL"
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
        </>
      )}
      <button
        disabled={busy || (setup && (loading || (!existing && !form.supplier)))}
      >
        {busy
          ? "Checking brand…"
          : openManagement
            ? "Open connected brand"
            : publishOnImport || automatic
              ? "Import and publish eligible products"
              : "Import all products"}
      </button>
      {existing ? (
        <p>Using saved settings for {existing.name}.</p>
      ) : (
        !setup && (
          <div className="pi-defaults">
            <strong>New brand defaults</strong>
            <ul>
              <li>Smart ₹99 pricing</li>
              <li>First publication after approval</li>
              <li>Scheduled stock and price checks</li>
              <li>New product discovery</li>
            </ul>
            <small>
              New supplier? Confirm their terms once before publishing.
            </small>
          </div>
        )
      )}
    </form>
    </>
  );
}
function Edit({ source, save, busy }) {
  // The editor remounts on a saved revision change. A polling refresh must
  // not turn unchanged settings into edits against a newer platform snapshot.
  const [baseline] = useState(source);
  const [form, update] = useState(source);
  const patch = connectionChanges(baseline, form);
  // A revision-only PATCH would invalidate an in-flight import.
  const canSave = !busy && Object.keys(patch).length > 1;
  const set = (k, v) => update((f) => ({ ...f, [k]: v }));
  return (
    <details id="catalogue-connection">
      <summary>Connection settings</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) save(patch);
        }}
      >
        <label>
          Authorized feed URL
          <small>
            BigCommerce stores can use a brand-hosted Catalog V3 feed.
          </small>
          <input
            aria-label="Authorized feed URL"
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
        <button disabled={!canSave}>Save settings</button>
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
  const selected = params.get("source");
  const [sources, setSources] = useState(null),
    [detail, setDetail] = useState(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [report, setReport] = useState(null);
  // An outdated deep link must never silently direct a repair to a different brand.
  const unavailable = !!(selected && selected !== "new" && sources && !sources.some(s => s.id === selected));
  const id = !sources || unavailable || selected === "new" ? "" : selected || sources[0]?.id || "";
  useEffect(() => {
    const c = new AbortController();
    setSources(null);
    request(token, "", "GET", null, c.signal)
      .then((data) => {
        if (!c.signal.aborted) setSources(data.sources);
      })
      .catch((error) => {
        if (!c.signal.aborted) setMessage(error.message);
      });
    return () => c.abort();
  }, [token]);
  // Explicit actions supersede pending background reads. A slow response
  // for the previous job must never undo a fresh activation or brand switch.
  const current = useRef(null);
  const [pollError, setPollError] = useState("");
  const refresh = useCallback(
    async (signal) => {
      if (!id) return;
      const snapshot = { loading: true };
      current.current = snapshot;
      try {
        const data = await request(token, "/" + id, "GET", null, signal);
        if (!signal?.aborted && current.current === snapshot) {
          snapshot.detail = data;
          snapshot.loadedAt = Date.now();
          setDetail(data);
          setPollError("");
        }
      } finally {
        snapshot.loading = false;
      }
    },
    [token, id],
  );
  useEffect(() => {
    const c = new AbortController();
    setDetail(null);
    setReport(null);
    setPollError("");
    current.current = null;
    if (!id) return;
    let timer, reading = false;
    function visibility() {
      clearTimeout(timer);
      if (!document.hidden) poll();
    }
    async function poll() {
      if (c.signal.aborted || reading || document.hidden) return;
      reading = true;
      const snapshot = current.current;
      const previous = snapshot?.detail;
      try {
        if (previous?.scan && Date.now() - snapshot.loadedAt < 60000) {
          const data = await request(token, "/repair/progress?source=" + encodeURIComponent(id),
            "GET", null, c.signal);
          if (c.signal.aborted || snapshot !== current.current) return;
          const next = updateProgress(previous, data);
          if (next) {
            snapshot.detail = next;
            setDetail(next);
            setPollError("");
          } else await refresh(c.signal);
        } else if (!snapshot?.loading) await refresh(c.signal);
      } catch {
        if (!c.signal.aborted) setPollError("Could not refresh the catalogue. Retrying automatically.");
      } finally {
        reading = false;
        if (!c.signal.aborted && !document.hidden) timer = setTimeout(poll, current.current?.detail?.scan?.active ? 3000 : 4000);
      }
    }
    document.addEventListener("visibilitychange", visibility);
    poll();
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      clearTimeout(timer);
      c.abort();
      current.current = null;
    };
  }, [refresh, token, id]);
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
      <h1>AI Brand Importer</h1>
      {unavailable && <p role="alert">This saved brand is unavailable. Select a connection or add a brand.</p>}
      {sources && !id && (
        <p className="pi-intro">
          Start a private catalogue or import using saved supplier settings.
          New listings stay private until you approve publication.
        </p>
      )}
      {message && <p role="alert">{message}</p>}
      {pollError && <p role="alert">{pollError}</p>}
      {sources == null && !message && <p role="status">Loading brands…</p>}
      {!!sources?.length && (
        <label className="pi-brand-picker">
          Connected brand
          <select
            disabled={busy}
            value={unavailable ? "" : id || "new"}
            onChange={(e) => {
              setMessage("");
              setParams({ source: e.target.value }, { replace: true });
            }}
          >
            {unavailable && <option value="" disabled>Select a connection</option>}
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value="new">+ Add brand</option>
          </select>
        </label>
      )}
      {id && <MarketplaceActivity key={id} token={token} source={id}
        request={request}
        unchecked={source?.id === id && !verificationView(detail).checked}
        running={source?.id === id && (detail.scan?.active === true || !!detail.verification?.pending)} />}
      {sources && !id && (
        <ConnectionForm
          key={draftKey(user)}
          {...{ token, run, busy, sources, user }}
          onCreated={(source) => {
            setSources((existing) => [
              source,
              ...existing.filter((s) => s.id !== source.id),
            ]);
            setParams({ source: source.id }, { replace: true });
          }}
        />
      )}
      {id && !(source?.id === id) && !message && (
        <p role="status">Checking the catalogue…</p>
      )}
      {id && source?.id === id && (
        <section className="pi-panel">
          {source.name && <Link className="text-link" to={"/admin/marketing/brand-promotions?brand=" + encodeURIComponent(source.name)}>
            Promote brand →
          </Link>}
          <ImportRepair
            evidenceLink={selected === source.id && params.get("missingEvidence") === "1"}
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
          >
            <details id="advanced">
              <summary>Connection and sync</summary>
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
                {source.origin} · {source.platform || (detail.verification?.pending ? "Checking catalogue" : "Platform not confirmed")} ·{" "}
                {source.paused
                  ? "Paused"
                  : source.lastError ||
                    (!source.platform ? "Check connection" : source.stale ? "Awaiting fresh inventory" : "Connected")}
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
                  [detail.counts.outOfStock, "Store records flagged out of stock (includes previews)"],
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
                  ["cancel", "Cancel job"],
                ].map(([k, label]) => (
                  <button key={k} disabled={busy} onClick={() => action(k)}>
                    {label}
                  </button>
                ))}
              </div>
              <ImportBatches key={source.id + "-" + source.revision + "-" + source.paused}
                {...{ source, token, request, run, busy, refresh }} />
              <Edit
                busy={busy}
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
            <details id="import-history">
              <summary>Import history</summary>
              {detail.jobs.map((j) => {
                const { checked, expected } = listingProgress(j, source);
                const problems = importProblems(j);
                const activation = j.mode === "activate";
                return (
                  <article key={j._id} id={"run-" + j._id}>
                    {j.mode === "prepare" && <p>Private catalogue check</p>}
                    {activation && <p>Live verification and activation</p>}
                    <strong>
                      {j.status === "partial"
                        ? activation ? "Partial check" : "Partial import"
                        : j.status === "connection-required"
                          ? "Supplier connection required"
                          : j.status}{" "}
                      · {date(j.createdAt)}
                    </strong>
                    {(j.active || expected) && (
                      <progress
                        value={expected ? checked : undefined}
                        max={expected || 1}
                        aria-label={j.discoveryMethod === "sitemap" ? "Catalogue pages checked" : "Products checked"}
                      />
                    )}
                    {activation ? (
                      <p><ActivationCounts job={j} /></p>
                    ) : <p>
                      {j.discovered} unique products found ·{" "}
                      {j.expected == null
                        ? "Brand total unavailable"
                        : "Source total " + j.expected}{" "}
                      · {j.published} newly published · {j.updated} updated ·{" "}
                      {j.skipped} already listed ·{" "}
                      {j.repaired != null && j.repaired + " recovered · "}
                      {j.review || 0} needing review
                    </p>}
                    {(j.methodA != null || j.methodB != null) &&
                      <p>Processed by catalogue · {j.methodA ?? "Not checked"} · By product page · {j.methodB ?? "Not checked"}
                        {j.recovered != null && " · Recovered by page " + j.recovered}
                        {j.duplicates != null && " · Duplicate rows prevented " + j.duplicates}</p>}
                    {!activation && problems && <p className="pub-problems">{problems}</p>}
                    {j.scanError && (
                      <p>
                        {j.scanError}{" "}
                        {j.active
                          ? "The worker will retry automatically."
                          : j.status === "connection-required" && "Check the authorized feed in Connection settings."}
                      </p>
                    )}
                    {j.issues?.map((e, i) => (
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
                  {report.counts.map((r) => r._id + " " + r.count).join(", ") ||
                    "No changes"}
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
                      await request(token, "/" + id + "/unpublish", "POST", {});
                      await refresh();
                    });
                }}
              >
                Unpublish all imported products
              </button>
            )}
            <nav aria-label="Brand tools">
              <Link to="/admin/automation">Automation</Link> ·{" "}
              <Link to="/admin/manual-fulfilment">Manual fulfilment</Link> ·{" "}
              <Link to="/admin/brands/inventory">Inventory Sync</Link> ·{" "}
              <Link to="/admin/brands/pricing">Pricing Automation</Link>
            </nav>
          </ImportRepair>
        </section>
      )}
    </div>
  );
}
