import MrpAutomation from "./MrpAutomation";
import { useState, useEffect, useRef } from "react";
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
    if (el.tagName === "DETAILS") el.open = true;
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
    smart99: !source.repairEnabled || source.priceMode === "smart99",
    dispatchConfirmed: !!source.dispatchConfirmed,
    statusSales: !!source.statusSales,
    inr: source.currency === "INR",
    autoPublish: source.repairEnabled ? source.autoPublish : true,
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
    [verified, verify] = useState(null);
  const terms = useRef(null);
  const latest = detail.jobs[0],
    active = latest?.active,
    locked = busy || active || source.paused;
  const outcome = detail.jobs.find((j) => j.mode === "publish");
  const revision = latest?._id + "-" + latest?.status;
  useEffect(() => {
    if (active) return;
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
        notice((old) => (old.startsWith("Verifying supplier") ? "" : old));
        fail("");
        if (outcome?.published && !outcome.active && !verified) {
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
            if (!abort.signal.aborted) verify({ offline: true });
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
      notice("Verifying supplier prices. You can leave this page.");
      done?.();
      await refresh();
    });
  const activateOnly =
    source.mrpDraftStatus === "complete" &&
    plan?.published > 0 &&
    !plan.candidates &&
    plan.rows.filter((r) => r.published).every((r) => !r.issues.length);
  const publish = () =>
    action(async () => {
      const selected = picked.length ? picked : undefined;
      await request(token, "/repair/apply", "POST", {
        ...form,
        token: plan.token,
        selected,
        activateOnly,
        confirm: true,
        publish: true,
      });
      save(key, {});
      verify(null);
      pick([]);
      notice("Publish request received. Checking the latest stock and prices.");
      await refresh();
    });
  const rows = plan?.rows || [];
  const groups = new Map();
  for (const row of rows)
    for (const issue of row.issues) {
      const [, title, cta, id] = gate(issue);
      if (!groups.has(title))
        groups.set(title, { title, cta, id, keys: new Set() });
      groups.get(title).keys.add(row.key);
    }
  const visible = rows.filter(
    (r) =>
      (filter === "All" ||
        state(r) === filter ||
        label(r) === filter ||
        groups.get(filter)?.keys.has(r.key)) &&
      [r.name, r.category, ...r.variants.map((v) => v.sku)]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const brand = rows[0]?.brand || source.brand || source.name;
  const filtered = visible.filter(eligible).map((r) => r.key);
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
          [
            plan?.rows.filter((r) => !r.published && r.issues.length).length,
            "Attention",
          ],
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
            value={latest.discovered}
            max={Math.max(
              1,
              latest.expected || detail.total,
              latest.discovered,
            )}
          />
          {latest.discovered} checked ·{" "}
          {latest.mode === "prepare" ? (
            <>
              {latest.mrpVerified ?? 0} verified · {latest.mrpMissing ?? 0}{" "}
              missing MRP · {latest.failed ?? 0} failed
            </>
          ) : (
            <>{latest.published} newly published</>
          )}{" "}
          {latest.scanError}
        </div>
      ) : (
        <>
          {outcome && !outcome.active && (
            <div className="pub-result" role="status">
              <b>Last publish request · {outcome.published} newly published</b>
              <p>
                {outcome.review} held for review · {outcome.failed} failed ·{" "}
                {outcome.status}
              </p>
              {verified && !verified.offline && verified.count > 0 ? (
                <p>
                  {verified.count} of {verified.total} active imported products
                  found in the public catalogue.
                </p>
              ) : (
                outcome.published > 0 && (
                  <p>Public visibility has not been confirmed.</p>
                )
              )}
            </div>
          )}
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
      {!active && latest?.mode === "prepare" && latest.scanError && (
        <p role="alert">{latest.scanError}</p>
      )}
      {plan && (
        <>
          <p className="pub-caption">
            Current settings ·{" "}
            {source.priceMode === "smart99"
              ? "Smart ₹99"
              : source.priceMode === "percentage"
                ? source.markup + "% markup"
                : source.priceMode}{" "}
            · Auto publish {source.autoPublish ? "on" : "off"} · Stock sync{" "}
            {source.syncStock ? "on" : "off"} · Price sync{" "}
            {source.syncPrice ? "on" : "off"}
          </p>
          {source.priceMode !== "smart99" &&
            (form.smart99 ? (
              <p className="pub-caption">
                <strong>Preview uses Smart ₹99.</strong> Your saved pricing
                stays unchanged until you confirm below.
              </p>
            ) : (
              <button
                disabled={locked}
                onClick={() => update({ smart99: true })}
              >
                Preview Smart ₹99 for this brand
              </button>
            ))}
          {groups.size > 0 && (
            <div className="pub-issues">
              <h3>
                {plan.candidates
                  ? "Remaining issues"
                  : "What needs your attention"}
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
                    <button disabled={busy} onClick={() => openGroup(g)}>
                      {g.cta}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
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
          ["smart99", "Use Smart ₹99 and verified offers"],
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
      <div id="publish-action">
        <button disabled={locked} className="pub-fix" onClick={fix}>
          Automatically Fix All Issues
        </button>
        {activateOnly ? (
          <>
            <p>
              Save the verified source and{" "}
              {form.smart99 ? "Smart ₹99" : "current pricing"} for existing and
              future products. This runs a fresh price check.
            </p>
            <button className="pub-main" disabled={locked} onClick={publish}>
              Confirm and update active listings
            </button>
          </>
        ) : plan && plan.candidates > 0 ? (
          <>
            {!form.autoPublish && (
              <button
                className="pub-fix"
                disabled={locked}
                onClick={() => update({ autoPublish: true })}
              >
                Enable automatic publishing for future imports
              </button>
            )}
            <p>
              Publish {picked.length || plan.candidates} products and save
              settings.{" "}
              {form.smart99
                ? "Smart ₹99 will apply to new and existing imports."
                : "Keep the current pricing method."}{" "}
              Future auto publishing {form.autoPublish ? "on" : "off"}. Manual
              overrides stay protected.
            </p>
            <button className="pub-main" disabled={locked} onClick={publish}>
              {picked.length
                ? "Publish selected (" + picked.length + ")"
                : "Publish All Eligible Products (" + plan.candidates + ")"}
            </button>
          </>
        ) : (
          plan &&
          !active && (
            <p>
              {plan.published === rows.length && rows.length
                ? "All imported listings are active."
                : "No products ready to publish. Complete the checks above."}
            </p>
          )
        )}
        <Link to={brandFilterPath(brand)}>
          View all {brand} products on store →
        </Link>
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
                checked={filtered.every((k) => picked.includes(k))}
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
                        checked={picked.includes(r.key)}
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
