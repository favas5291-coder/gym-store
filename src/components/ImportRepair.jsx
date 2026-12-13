import MrpAutomation from "./MrpAutomation";
import { useState, useEffect, useRef, useMemo } from "react";
import SupplierRequest from "./SupplierRequest";
import { publicationAction } from "../utils/brandPublication";
import { useCatalog } from "../context/CatalogContext";
import { clearPublicProductReads } from "../services/productApi";
import { Link } from "react-router-dom";
import { brandFilterPath } from "../utils/brandIdentity";
import { money } from "../utils/productPricing";

const gates = [
  [
    /MRP is missing|Supply verified MRP/i,
    "Verified MRP needed",
    "Connect MRP source",
    "mrp-setup",
  ],
  [
    /MRP authorization|MRP source|supplier MRP feed/i,
    "Check MRP source access or approval",
    "Review source",
    "mrp-setup",
  ],
  [/exceeds.*MRP/i, "Selling price exceeds MRP", "Review prices", "review"],
  [/MRP/i, "Price exceeds or conflicts with MRP", "Review prices", "review"],
  [
    /supplier and enable|supplier account/i,
    "Supplier needs verification",
    "Complete supplier setup",
    "supplier",
  ],
  [
    /dispatch|one-unit|INR pricing|INR source/i,
    "Confirm your supplier’s terms",
    "Set up supplier",
    "terms",
  ],
  [/category/i, "Category is missing", "Set a default category", "advanced"],
  [
    /variant labels|ambiguous|photograph|unavailable|promotion outside/i,
    "Refresh product details",
    "Automatically fix issues",
    "fix",
  ],
  [
    /listing|protected/i,
    "Existing or protected listing",
    "Review matches",
    "review",
  ],
  [
    /feed|inventory|stock|quantity|commercial|costs|marketplace/i,
    "Supplier data needed",
    "Review connection",
    "advanced",
  ],
];
const gate = (issue) =>
  gates.find(([re]) => re.test(issue)) || [
    null,
    issue,
    "Review products",
    "review",
  ];
const eligible = (r) => !r.published && !r.issues.length;
const state = (r) =>
  r.published ? "Published" : r.issues.length ? "Attention" : "Ready";
const label = (r) =>
  r.stock === "out"
    ? "Out of stock"
    : r.stock === "partial"
      ? "Some options sold out"
      : r.stock === "in"
        ? "In stock"
        : "Stock unknown";
function read(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}
function save(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
function scroll(id) {
  const el = document.getElementById(id);
  if (el) {
    for (let node = el; node; node = node.parentElement) {
      if (node.tagName === "DETAILS") node.open = true;
    }
    el.scrollIntoView({ block: "center" });
  }
}
export default function ImportRepair({
  source,
  request,
  token,
  refresh,
  busy,
  run,
  detail,
  user,
}) {
  const { refreshProducts, publicRoute } = useCatalog();
  const key =
    "gd-brand-setup-" +
    (user?._id || user?.id) +
    "-" +
    source.id +
    "-" +
    (source.revision || 0);
  const [form, set] = useState(() => ({
    source: source.id,
    smart99:
      source.priceMode === "smart99" && source.pricingBasis !== "supplierCost",
    dispatchConfirmed: !!source.dispatchConfirmed,
    statusSales: !!source.statusSales,
    inr: source.currency === "INR",
    autoPublish: !!source.autoPublish,
    ceilingProfit: source.ceilingProfit ?? "",
    releaseWhenReady: !!source.releaseWhenReady,
    syncPrice: source.syncPrice !== false,
    syncStock: source.syncStock !== false,
    importNew: source.importNew !== false,
    mrps: "",
    ...read(key),
  }));
  const [plan, preview] = useState(null),
    [q, search] = useState(""),
    [filter, select] = useState("All"),
    [limit, more] = useState(12),
    [picked, pick] = useState([]),
    [message, notice] = useState(""),
    [error, fail] = useState(""),
    [reload, retry] = useState(0),
    [verified, verify] = useState(null),
    [approval, approve] = useState(""),
    [profitEnabled, allowProfit] = useState(form.ceilingProfit !== "");
  const terms = useRef(null);
  const latest = detail.jobs[0],
    active = latest?.active,
    locked = busy || active || source.paused;
  const outcome = detail.jobs.find(
    (j) => j.mode === "publish" || j.published > 0 || j.mode === "import",
  );
  const revision = latest?._id + "-" + latest?.status;
  useEffect(() => {
    if (active && latest.mode !== "sync") return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await request(
          token,
          "/repair/preview",
          "POST",
          form,
          abort.signal,
        );
        if (abort.signal.aborted) return;
        preview(data);
        const available = new Set(data.rows.filter(eligible).map((r) => r.key));
        pick((selected) => selected.filter((key) => available.has(key)));
        notice((old) =>
          old.startsWith("Verifying supplier") || old.startsWith("Checking the")
            ? ""
            : old,
        );
        fail("");
        if (data.published && !active && verified?.job !== revision) {
          const ids = new Set(
            data.rows.filter((r) => r.published).map((r) => r.productId),
          );
          try {
            // Reuse the refreshed public rows in Shop, including same-tab navigation.
            clearPublicProductReads();
            publicRoute.invalidate();
            const products = await refreshProducts();
            if (!abort.signal.aborted) {
              verify({
                job: revision,
                count: products.filter((p) => ids.has(p._id || p.id)).length,
                total: ids.size,
              });
              try {
                localStorage.setItem(
                  "gymdrobe-catalog-updated",
                  String(Date.now()),
                );
              } catch {
                /* tab-only mode */
              }
            }
          } catch {
            if (!abort.signal.aborted) verify({ offline: true, job: revision });
          }
        }
      } catch (e) {
        if (!abort.signal.aborted) fail(e.message);
      }
    }, 180);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [
    active,
    revision,
    reload,
    form,
    token,
    request,
    refreshProducts,
    outcome?._id,
    outcome?.published,
  ]);
  const update = (patch) => {
    const next = { ...form, ...patch };
    if (!next.dispatchConfirmed) next.statusSales = false;
    if (!next.autoPublish) next.releaseWhenReady = false;
    if (!next.smart99) {
      allowProfit(false);
      next.ceilingProfit = "";
    }
    approve("");
    set(next);
    preview(null);
    pick([]);
    fail("");
    notice(
      save(key, next)
        ? "Setup saved in this tab. Apply it when publishing."
        : "Keep this tab open until publishing.",
    );
  };
  function action(fn) {
    run(async () => {
      fail("");
      try {
        await fn();
      } catch (e) {
        fail(e.message);
      }
    });
  }
  const fix = () =>
    action(async () => {
      await request(token, "/repair/prepare", "POST", { source: source.id });
      notice(
        "Checking the brand for current details. Your live listings stay unchanged.",
      );
      await refresh();
    });
  async function download() {
    const { template } = await import("../utils/supplierSheet");
    const url = URL.createObjectURL(
      new Blob([template(plan.rows)], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.download = "supplier-MRP.csv";
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  const upload = (file) =>
    action(async () => {
      const { readSheet } = await import("../utils/supplierSheet");
      const mrps = await readSheet(file, plan.rows);
      update({ mrps });
      notice(
        mrps.split("\n").length +
          " prices matched. Check the proposed prices below.",
      );
    });
  const verifyAll = (automation, done) =>
    action(async () => {
      await request(token, "/repair/verify", "POST", {
        source: source.id,
        revision: source.revision,
        automation,
      });
      pick([]);
      approve("");
      notice("Verifying supplier prices. You can leave this page.");
      done?.();
      await refresh();
    });
  const canActivate =
    source.mrpDraftStatus === "complete" &&
    plan?.published > 0 &&
    !plan.candidates &&
    plan.rows.filter((r) => r.published).every((r) => !r.issues.length);
  const operation = publicationAction(plan, form, picked, approval);
  const publish = (activateOnly = false) =>
    action(async () => {
      if (
        activateOnly
          ? !canActivate || (plan.liveChange && approval !== plan.token)
          : !operation.submit
      )
        return;
      const selected = picked.length ? picked : undefined;
      await request(token, "/repair/apply", "POST", {
        ...form,
        token: plan.token,
        selected,
        activateOnly,
        remaining: !activateOnly,
        applyLive: !!plan.liveChange && approval === plan.token,
        confirm: true,
        publish: true,
      });
      save(key, {});
      verify(null);
      pick([]);
      notice("Checking the latest stock and prices. You can leave this page.");
      await refresh();
    });
  const rows = useMemo(() => plan?.rows || [], [plan]);
  const groups = useMemo(() => {
    const groups = new Map();
    for (const row of rows)
      for (const issue of row.issues) {
        const [, title, cta, id] = gate(issue);
        if (!groups.has(title))
          groups.set(title, { title, cta, id, keys: new Set() });
        groups.get(title).keys.add(row.key);
      }
    return groups;
  }, [rows]);
  const visible = useMemo(
    () =>
      rows.filter(
        (r) =>
          (filter === "All" ||
            state(r) === filter ||
            label(r) === filter ||
            groups.get(filter)?.keys.has(r.key)) &&
          [r.name, r.category, ...r.variants.map((v) => v.sku)]
            .join(" ")
            .toLowerCase()
            .includes(q.trim().toLowerCase()),
      ),
    [filter, groups, q, rows],
  );
  const brand = rows[0]?.brand || source.brand || source.name;
  const filtered = useMemo(
    () => visible.filter(eligible).map((r) => r.key),
    [visible],
  );
  const selectedKeys = useMemo(() => new Set(picked), [picked]);
  const missing = groups.get("Verified MRP needed")?.keys.size || 0;
  const needsOnlyMrp = missing > 0 && groups.size === 1;
  const priceChanges = rows.filter(
    (r) =>
      r.published &&
      r.price != null &&
      r.current != null &&
      r.price !== r.current,
  );
  const previewPending = ["failed", "partial", "pending"].includes(
    source.mrpDraftStatus,
  );
  const seeStore = (
    <Link to={brandFilterPath(brand)}>
      View all {brand} products on store →
    </Link>
  );

  const mrpAction = needsOnlyMrp && (
    <div className="pub-next">
      <h3>
        {missing} {missing === 1 ? "product needs" : "products need"} a verified
        MRP
      </h3>
      <p>
        Connect one supplier price list for this brand. A crossed-out price
        alone cannot verify the maximum retail price.
      </p>
      <div>
        <button
          disabled={busy}
          className={plan.candidates ? "pub-secondary" : ""}
          onClick={() => scroll("mrp-setup")}
        >
          Connect MRP source
        </button>
        <button
          className="pub-secondary"
          disabled={busy}
          onClick={() => scroll("prices")}
        >
          Upload a price list
        </button>
      </div>
    </div>
  );
  const openGroup = (g) => {
    select(g.title);
    search("");
    more(12);
    if (g.id === "fix") fix();
    else scroll(g.id === "review" ? "product-review" : g.id);
  };
  return (
    <section className="publication">
      <div className="pub-heading">
        <h2>{source.name}</h2>
        <span>
          {source.paused
            ? "Paused"
            : source.stale
              ? "Check connection"
              : "Connected"}
        </span>
      </div>
      <div className="pub-totals">
        {[
          [detail.total, "Found"],
          [detail.counts.active, "Published"],
          [plan?.candidates, "Ready"],
          [plan ? operation.waiting : undefined, "Attention"],
        ].map(([n, s]) => (
          <div key={s}>
            <b>{n ?? "–"}</b>
            {s}
          </div>
        ))}
      </div>
      {active ? (
        <div role="status">
          <b>
            {latest.mode === "publish"
              ? "Publishing eligible listings"
              : latest.mode === "prepare"
                ? source.mrpDraftStatus === "pending"
                  ? "Verifying MRPs"
                  : "Refreshing product details"
                : "Checking the catalogue"}
          </b>
          <progress
            aria-label="Products checked"
            value={latest.discovered}
            max={Math.max(
              1,
              latest.expected || detail.total,
              latest.discovered,
            )}
          />
          {latest.discovered}
          {latest.expected != null && " of " + latest.expected} checked ·{" "}
          {latest.mode === "prepare" ? (
            <>
              {latest.mrpVerified ?? 0} verified · {latest.mrpMissing ?? 0}{" "}
              missing MRP · {latest.failed ?? 0} failed
            </>
          ) : (
            <>
              {latest.published} newly published · {latest.updated} updated ·{" "}
              {latest.review ?? 0} held · {latest.failed} failed
              {latest.repaired > 0
                ? " · " + latest.repaired + " recovered"
                : ""}
            </>
          )}{" "}
          {latest.scanError}
        </div>
      ) : (
        <>
          {latest?.mode === "prepare" && (
            <p role="status">
              Refreshed {latest.updated} product records · {latest.failed}{" "}
              failed. No products published by this check.
            </p>
          )}
          {!plan && !error && (
            <p role="status">
              Checking prices, stock and supplier requirements…
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button
            onClick={() => {
              fail("");
              retry(reload + 1);
            }}
          >
            Refresh review
          </button>
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <p className="pub-caption">
        {source.priceMode === "smart99"
          ? "Smart ₹99"
          : source.priceMode === "percentage"
            ? source.markup + "% markup"
            : source.priceMode}
        {" · "}Auto publish {source.autoPublish ? "on" : "off"} ·{" "}
        {source.syncStock && source.syncPrice
          ? "Price & stock sync on"
          : "Stock sync " +
            (source.syncStock ? "on" : "off") +
            " · Price sync " +
            (source.syncPrice ? "on" : "off")}
      </p>
      {!active && latest?.scanError && <p role="alert">{latest.scanError}</p>}
      {!active && outcome && !outcome.active && (
        <p className="pub-receipt" role="status">
          Last {outcome.mode === "sync" ? "sync" : "request"} ·{" "}
          {outcome.published} published
          {" · "}
          {outcome.review || 0} held · {outcome.failed} failed
          {outcome.repaired != null && " · " + outcome.repaired + " recovered"}
          {outcome.updated > 0 ? " · " + outcome.updated + " updated" : ""}
          {outcome.skipped > 0
            ? " · " + outcome.skipped + " already listed"
            : ""}
        </p>
      )}
      {source.paused && (
        <button onClick={() => scroll("advanced")}>
          Open settings to resume this brand
        </button>
      )}
      <div id="publish-action">
        {plan && !previewPending && (!active || latest.mode === "sync") && (
          <>
            {!operation.count && mrpAction}
            {operation.waiting > 0 && !picked.length && form.autoPublish && (
              <label className="pub-check">
                <input
                  type="checkbox"
                  checked={!!form.releaseWhenReady}
                  disabled={busy}
                  onChange={(e) =>
                    update({ releaseWhenReady: e.target.checked })
                  }
                />
                Publish waiting products automatically once all checks pass.
                Manually hidden products stay private.
              </label>
            )}
            {operation.waiting > 0 && !form.autoPublish && (
              <button
                className="pub-secondary"
                disabled={locked}
                onClick={() => scroll("terms")}
              >
                Set up automatic publishing
              </button>
            )}
            {plan.liveChange && (
              <div className="pub-review">
                <p>
                  These settings also affect your {plan.published} active
                  listings. Check the updated prices below before approving.
                </p>
                {priceChanges.length > 0 && (
                  <details>
                    <summary>
                      {priceChanges.length} live product prices will change
                    </summary>
                    <div className="mrp-choices">
                      {priceChanges.map((row) => (
                        <p key={row.key}>
                          {row.name} · {money(row.current)} → {money(row.price)}
                        </p>
                      ))}
                    </div>
                  </details>
                )}
                <label className="pub-check">
                  <input
                    type="checkbox"
                    disabled={locked}
                    checked={approval === plan.token}
                    onChange={(e) =>
                      approve(e.target.checked ? plan.token : "")
                    }
                  />
                  I approve the previewed pricing changes for active listings.
                </label>
              </div>
            )}
            {operation.count || (operation.waiting && operation.releasing) ? (
              <>
                <p>
                  {operation.count
                    ? operation.count + " ready now. "
                    : "None ready yet. Save this policy and check again now. "}
                  {form.smart99 ? "Smart ₹99 pricing" : "Saved pricing"} ·
                  Future auto publishing {form.autoPublish ? "on" : "off"}.
                  {form.mrps && " This saves your uploaded MRPs."}
                  {operation.releasing &&
                    " Eligible waiting products will publish after verification."}
                </p>
                <button
                  className="pub-main"
                  disabled={locked || !operation.submit}
                  onClick={() => publish()}
                >
                  {operation.label}
                </button>
              </>
            ) : operation.waiting === 0 && rows.length > 0 ? (
              <p>All imported listings are active.</p>
            ) : !rows.length ? (
              <p>
                No imported products yet. Check the connection and import
                history below.
              </p>
            ) : !needsOnlyMrp ? (
              <p>
                No products ready yet. Resolve the checks below for the whole
                brand.
              </p>
            ) : null}
            {operation.count > 0 && mrpAction}
          </>
        )}
        {!active && detail.counts.active > 0 && (
          <div>
            {seeStore}
            <small role="status">
              {verified?.job === revision
                ? verified.offline
                  ? "Could not verify public visibility. Check the store link."
                  : verified.count +
                    " of " +
                    verified.total +
                    " active imported products found in the public catalogue."
                : "Checking the public catalogue…"}
            </small>
          </div>
        )}
      </div>
      {plan && groups.size > 0 && !needsOnlyMrp && (
        <div className="pub-issues">
          <h3>
            {plan.candidates ? "Remaining issues" : "What needs your attention"}
          </h3>
          <small>One product can need several checks.</small>
          {[...groups.values()].map((g) => (
            <div key={g.title}>
              <strong>
                {g.keys.size} · {g.title}
              </strong>
              {g.id === "supplier" ? (
                <Link to="/admin/suppliers">{g.cta}</Link>
              ) : (
                <button
                  disabled={busy || (g.id === "fix" && locked)}
                  onClick={() => openGroup(g)}
                >
                  {g.cta}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <SupplierRequest
        key={source.id}
        source={source}
        plan={plan}
        request={request}
        token={token}
        locked={locked}
        mrps={form.mrps}
        onPreview={(mrps) => update({ mrps })}
      />
      {source.mrpAutomation && (
        <MrpAutomation
          key={source.mrpAutomation.confirmedAt || "auto"}
          source={source}
          plan={plan}
          locked={locked}
          verify={verifyAll}
          go={scroll}
        />
      )}
      {canActivate && (
        <details>
          <summary>Use this MRP source on active listings</summary>
          <p>
            Save the verified source and pricing for existing and future
            listings. This does not publish waiting products.
          </p>
          <button
            disabled={locked || (plan.liveChange && approval !== plan.token)}
            onClick={() => publish(true)}
          >
            Update active listings only
          </button>
        </details>
      )}
      {plan?.catalogueAlerts?.length > 0 && (
        <details className="pub-warnings">
          <summary>
            Review possible catalogue mismatches ({plan.catalogueAlerts.length})
          </summary>
          <p>
            Check these listings before making changes. No products were merged
            or removed.
          </p>
          {plan.catalogueAlerts.map((item, i) => (
            <p key={item.id + "-" + i}>
              <Link to={"/product/" + item.id}>{item.name}</Link> ·{" "}
              {item.reason}
            </p>
          ))}
        </details>
      )}

      <details id="terms" ref={terms}>
        <summary>Supplier settings · {plan?.supplier || source.name}</summary>
        <p>
          Confirm once for this brand. Only confirm terms your supplier has
          approved.
        </p>
        {[
          ["inr", "Supplier prices are in Indian rupees"],
          ["dispatchConfirmed", "Supplier confirms direct dispatch"],
          ...(source.platform === "shopify"
            ? [["statusSales", "Allow verified single-unit purchases"]]
            : []),
          ...(source.priceMode !== "smart99" || source.pricingBasis !== "retail"
            ? [
                [
                  "smart99",
                  "Switch to Smart ₹99 on the brand retail price and verified offers",
                ],
              ]
            : []),
          ["autoPublish", "Automatically publish future eligible products"],
          ["syncStock", "Update stock automatically"],
          ["syncPrice", "Update prices automatically"],
          ["importNew", "Discover new products"],
        ].map(([k, t]) => (
          <div key={k}>
            <label className="pub-check">
              <input
                type="checkbox"
                disabled={
                  busy ||
                  (k === "statusSales" && !form.dispatchConfirmed) ||
                  (k === "inr" && source.currency === "INR")
                }
                checked={form[k]}
                onChange={(e) => update({ [k]: e.target.checked })}
              />
              {t}
            </label>
            {k === "statusSales" && (
              <small>
                Only if your supplier guarantees one unit when availability is
                shown without counts. GymDrobe checks again before checkout.
              </small>
            )}
          </div>
        ))}
        {form.smart99 && (
          <>
            <label className="pub-check">
              <input
                type="checkbox"
                checked={profitEnabled}
                disabled={busy}
                onChange={(e) => {
                  allowProfit(e.target.checked);
                  if (!e.target.checked) update({ ceilingProfit: "" });
                }}
              />
              If Smart ₹99 exceeds verified MRP, allow selling at MRP when the
              profit requirement is met
            </label>
            {profitEnabled && (
              <>
                <label>
                  Minimum net profit per unit (₹)
                  <input
                    disabled={busy}
                    type="number"
                    min="0"
                    step=".01"
                    value={form.ceilingProfit}
                    onChange={(e) => update({ ceilingProfit: e.target.value })}
                  />
                </label>
                <small>
                  Requires verified costs for the supplier, shipping, gateway
                  and tax. A blank amount keeps this option off.
                </small>
              </>
            )}
          </>
        )}
        <button
          onClick={() => {
            terms.current.open = false;
            scroll("publish-action");
          }}
        >
          Save draft &amp; continue
        </button>
      </details>
      <details id="prices">
        <summary>
          Supplier price list{" "}
          {form.mrps ? "· " + form.mrps.split("\n").length + " matched" : ""}
        </summary>
        <p>
          Use verified maximum retail prices from your supplier. A crossed-out
          price alone does not establish MRP.
        </p>
        <div className="pi-actions">
          {source.mrpAutomation && (
            <button disabled={locked} onClick={() => scroll("mrp-setup")}>
              Connect a recurring list
            </button>
          )}
          <button disabled={!plan || busy} onClick={() => action(download)}>
            Download template
          </button>
          <button
            disabled={!plan}
            onClick={() => {
              select("Verified MRP needed");
              search("");
              scroll("product-review");
            }}
          >
            Review missing MRPs
          </button>
        </div>
        <label>
          Upload supplier price list
          <input
            disabled={!plan || busy}
            type="file"
            accept=".csv,.xlsx"
            onChange={(e) => {
              const file = e.target.files[0];
              e.target.value = "";
              if (file) upload(file);
            }}
          />
        </label>
        <small>
          CSV or Excel (.xlsx), up to 5 MB. Include MRP and a SKU, ID, barcode
          or product URL. Use the first sheet and plain values. Each upload
          replaces your unsaved prices.
        </small>
        {form.mrps && (
          <button onClick={() => update({ mrps: "" })}>Clear upload</button>
        )}
      </details>
      <div className="pub-diagnose">
        <button disabled={locked} className="pub-secondary" onClick={fix}>
          Automatically Fix All Issues
        </button>
        <small>
          Refresh missing details from the brand for review. Live prices and
          publication stay unchanged.
        </small>
      </div>
      {plan && (
        <section id="product-review">
          <h3>Products · {visible.length}</h3>
          <div className="pi-fields">
            <input
              aria-label="Search products"
              placeholder="Search products or SKU"
              type="search"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            <select
              aria-label="Filter products"
              value={filter}
              onChange={(e) => {
                select(e.target.value);
                more(12);
              }}
            >
              {[
                ...new Set([
                  "All",
                  "Ready",
                  "Published",
                  "Attention",
                  "Out of stock",
                  ...groups.keys(),
                  filter,
                ]),
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          {filtered.length > 0 && (
            <label className="pub-check">
              <input
                type="checkbox"
                checked={filtered.every((k) => selectedKeys.has(k))}
                onChange={(e) => pick(e.target.checked ? filtered : [])}
              />
              Select all {filtered.length} eligible results
            </label>
          )}
          {picked.length > 0 && (
            <button onClick={() => scroll("publish-action")}>
              Review {picked.length} selected
            </button>
          )}
          <div className="pub-grid">
            {visible.slice(0, limit).map((r) => {
              const v = r.variants
                .filter((v) => v.price)
                .sort((a, b) => a.price - b.price)[0];
              return (
                <article key={r.key}>
                  {r.image && (
                    <img
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      src={r.image}
                      alt=""
                    />
                  )}
                  <label className="pub-check">
                    {eligible(r) && (
                      <input
                        type="checkbox"
                        aria-label={"Select " + r.name}
                        checked={selectedKeys.has(r.key)}
                        onChange={(e) =>
                          pick(
                            e.target.checked
                              ? [...picked, r.key]
                              : picked.filter((k) => k !== r.key),
                          )
                        }
                      />
                    )}
                    <span data-state={state(r)}>{state(r)}</span>
                  </label>
                  <small>
                    {r.brand} · {r.category || "Unassigned"}
                  </small>
                  <h4>{r.name}</h4>
                  <small>{label(r)}</small>
                  <p>
                    {v?.source != null && (
                      <>
                        Source {money(v.source)}
                        <br />
                      </>
                    )}
                    <b>{r.price ? money(r.price) : "Check price"}</b>{" "}
                    {v?.discount > 0 && v.discount + "% off"}
                  </p>
                  {r.mrpVerified ? (
                    <small>✓ MRP verified</small>
                  ) : r.mrpExempt ? (
                    <small>Documented exemption</small>
                  ) : null}
                  {r.issues.map((i) => (
                    <small key={i}>{i} </small>
                  ))}
                  <details>
                    <summary>{r.variants.length} options</summary>
                    {r.url?.startsWith("https://") && (
                      <a href={r.url} target="_blank" rel="noreferrer">
                        View original
                      </a>
                    )}
                    {r.variants.map((o, i) => (
                      <p key={i}>
                        {o.option} · {o.sku} ·{" "}
                        {o.price ? money(o.price) : "Review"} ·{" "}
                        {o.mrp ? (
                          <span>
                            MRP {money(o.mrp)} · {o.mrpMethod} ·{" "}
                          </span>
                        ) : r.mrpExempt ? null : (
                          "MRP missing · "
                        )}
                        {o.availability === false
                          ? "Sold out"
                          : o.quantity != null
                            ? o.quantity + " units"
                            : o.availability
                              ? "Available, count unknown"
                              : "Unknown"}
                      </p>
                    ))}
                  </details>
                </article>
              );
            })}
          </div>
          {visible.length > limit && (
            <button onClick={() => more(limit + 24)}>Show more products</button>
          )}
        </section>
      )}
    </section>
  );
}
