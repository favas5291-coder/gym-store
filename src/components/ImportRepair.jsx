import ImportOptionPrices from "./ImportOptionPrices";
import { matchesOption } from "../utils/importPricing";
import MrpAutomation from "./MrpAutomation";
import SalesReadiness from "./SalesReadiness";
import CatalogueScan from "./CatalogueScan";
import ImportStatus from "./ImportStatus";
import { verificationView } from "../utils/importVerification";
import MissingEvidence from "./MissingEvidence";
import { orderableOffer } from "../utils/productPurchase";
import { useState, useEffect, useMemo } from "react";
import SupplierRequest from "./SupplierRequest";
import "./BrandConsole.css";
import {
  canActivateListings,
  importProblems,
  observedStock,
  listingProgress,
  primaryAction,
  publicationAction,
} from "../utils/brandPublication";
import { count, stamp } from "../utils/salesReadiness";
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
  [/MRP evidence expired/i, "Expired MRP evidence", "Review source", "mrp-setup"],
  [/official variant prices disagree/i, "Conflicting MRPs", "Review prices", "review"],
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
  r.catalogueOnly ? "Ordering paused" : r.published ? "Published" : r.issues.length ? "Attention" : "Ready";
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
    if (id === "product-review") el.focus({ preventScroll: true });
    el.scrollIntoView({ block: id === "product-review" ? "start" : "center" });
  }
}

export function ActivationCounts({ job }) {
  return (
    <span>
      Newly activated products · {count(job.published)}{" · "}
      Newly shoppable variants · {count(job.activatedVariants)}{" · "}
      Held for review · {count(job.review)}{" · "}
      Failed checks · {count(job.failed)}
      {job.outOfScope > 0 && <> · Outside approved scope · {count(job.outOfScope)}</>}
    </span>
  );
}

function ActivationReceipt({ job }) {
  const result = {
    completed: "Completed",
    "needs-review": "Needs review",
    partial: "Partially completed",
    failed: "Failed",
  }[job.status] || "Check status in Advanced Settings";
  return (
    <div className="pub-activation-result" role="status">
      <strong>Last live check · {result}</strong>
      <small>{stamp(job.updatedAt)} · Source products reviewed · {count(job.discovered)}</small>
      <ActivationCounts job={job} />
      {job.scanError && <small>{job.scanError}</small>}
    </div>
  );
}

export default function ImportRepair({
  source,
  request,
  token,
  refresh,
  busy,
  run,
  detail,
  evidenceLink,
  user,
  children,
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
  const [snapshot, setSnapshot] = useState(null);
  const [reply, setReply] = useState("none");
  const [changed, edited] = useState(() => !!read(key).source);
  const back = () => {
    document.getElementById("brand-advanced").open = false;
    document
      .getElementById("publish-action")
      .scrollIntoView({ block: "center" });
  };
  const verification = verificationView(detail);
  const latest = detail.jobs[0],
    active = !!latest?.active || verification.pending,
    locked = busy || active || source.paused;
  const scanning = latest?.active && latest.discoveryMethod === "sitemap";
  const lastActivation = detail.jobs.find(job => job.mode === "activate");
  const outcome = latest && ["publish", "import", "sync"].includes(latest.mode)
    ? latest
    : null;
  const problems = importProblems(latest);
  const connectionRequired = latest?.status === "connection-required";
  const catalogueUnchecked = !verification.checked && (!source.platform || !!verification.problem);
  const revision = latest?._id + "-" + latest?.status;
  useEffect(() => {
    // The live scan has lightweight checkpoints. Rebuilding a catalogue
    // preview on each batch would compete with the worker for the database.
    if (active || catalogueUnchecked) {
      preview(null);
      return;
    }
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
        setSnapshot(data.salesReadiness || null);
        const available = new Set(data.rows.filter(eligible).map((r) => r.key));
        pick((selected) => selected.filter((key) => available.has(key)));
        notice((old) =>
          old.startsWith("Checking the")
            ? ""
            : old,
        );
        fail("");
        if ((data.published || data.rows.some(r => r.catalogueOnly)) && !active && verified?.job !== revision) {
          const ids = new Set(
            data.rows.filter((r) => r.published || r.catalogueOnly).map((r) => r.productId),
          );
          try {
            // Reuse the refreshed public rows in Shop, including same-tab navigation.
            clearPublicProductReads();
            publicRoute.invalidate();
            const products = await refreshProducts();
            if (!abort.signal.aborted) {
              const seen = products.filter(p => ids.has(p._id || p.id));
              verify({
                job: revision,
                count: seen.length,
                previews: seen.filter(p => p.catalogueOnly).length,
                available: seen.filter(p => orderableOffer(p)).length,
                sold: seen.filter(p => !p.catalogueOnly && p.stockStatus === "out-of-stock").length,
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
    scanning,
    verification.checked,
    catalogueUnchecked,
    source.platform,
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
    edited(true);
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
      await request(token, "/repair/prepare", "POST", { source: source.id, revision: source.revision });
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
      back();
    });
  const verifyAll = (automation, done) =>
    action(async () => {
      const result = await request(token, "/repair/verify", "POST", {
        source: source.id,
        revision: source.revision,
        automation,
      });
      if (!result?.success || !result.job) throw Error("Couldn’t confirm verification. Refresh the connection to check.");
      pick([]);
      approve("");
      // The pending state is refreshed from the server, including when a
      // follow-up finishes before this tab can poll again.
      notice("");
      done?.();
      await refresh();
    });
  const retryFailures = () => {
    if (busy || !verification.canRetry) return;
    action(async () => {
      const result = await request(token, "/repair/retry", "POST", {
        source: source.id, revision: source.revision,
      });
      if (!result?.success || !result.job) throw Error("Couldn’t confirm the retry. Check the import history.");
      pick([]);
      approve("");
      await refresh();
    });
  };
  const activateEligible = () => {
    if (locked || !canActivateListings(source)) return;
    action(async () => {
      // Never attach edits, supplier uploads, selected rows or publication
      // permissions to a check of previously approved listings.
      const result = await request(token, "/repair/activate", "POST", {
        source: source.id,
        revision: source.revision,
      });
      if (!result?.success || !result.scheduled || !result.job)
        throw Error("Could not confirm the live check. Refresh to check its status.");
      approve("");
      verify(null);
      await refresh();
    });
  };
  const canActivate =
    source.mrpDraftStatus === "complete" &&
    plan?.published > 0 &&
    !plan.candidates &&
    plan.rows.filter((r) => r.published).every((r) => !r.issues.length);
  // Only the deliberate whole-brand action can extend automatic publication
  // to waiting rows. Keep edited settings and subset choices independent.
  const approveWaiting = !!(plan?.ready && form.autoPublish && !changed &&
    !source.releaseWhenReady && !picked.length);
  const operation = publicationAction(plan, form, picked, approval, approveWaiting);
  const publish = (activateOnly = false, settingsOnly = false) =>
    action(async () => {
      if (
        activateOnly
          ? !canActivate || !operation.authorized
          : settingsOnly
            ? !plan || !operation.authorized || !changed
            : !operation.submit
      )
        return;
      const selected = picked.length ? picked : undefined;
      await request(token, "/repair/apply", "POST", {
        ...form,
        token: plan.token,
        selected,
        ...(!selected && !activateOnly && !settingsOnly && plan.ready ? {
          publishAll: true,
          showPending: true,
          approveWaiting,
          confirmContent: !source.contentApproved,
        } : {}),
        activateOnly,
        remaining: !activateOnly,
        applyLive: !!plan.liveChange && approval === plan.token,
        confirm: true,
        publish: !settingsOnly,
      });
      save(key, {});
      edited(false);
      verify(null);
      pick([]);
      notice("Checking the latest stock and prices. You can leave this page.");
      await refresh();
    });
  const rows = useMemo(() => plan?.rows || [], [plan]);
  const stock = useMemo(() => observedStock(rows), [rows]);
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
            (filter === "Ready" && eligible(r)) ||
            (filter === "Fully verified" && r.mrpVerified === true) ||
            label(r) === filter ||
            (filter === "Verified MRP needed" && r.missingVariants > 0) ||
            groups.get(filter)?.keys.has(r.key)) &&
          ([r.name, r.category].join(" ").toLowerCase().includes(q.trim().toLowerCase()) ||
            r.variants.some(v => matchesOption(v, q.trim().toLowerCase()))),
      ),
    [filter, groups, q, rows],
  );
  const brand = rows[0]?.brand || source.brand || source.name;
  const filtered = useMemo(
    () => visible.filter(eligible).map((r) => r.key),
    [visible],
  );
  const selectedKeys = useMemo(() => new Set(picked), [picked]);
  const missing = rows.filter(
    (r) =>
      !r.published &&
      !r.protected &&
      !r.excluded &&
      groups.get("Verified MRP needed")?.keys.has(r.key),
  ).length;
  const priceChanges = rows.filter(
    (r) =>
      r.published &&
      r.price != null &&
      r.current != null &&
      (r.price !== r.current || r.variantChange),
  );
  const previewPending = ["failed", "partial", "pending"].includes(
    source.mrpDraftStatus,
  );
  const store = brandFilterPath(brand);
  const job = latest?.active ? listingProgress(latest, source) : null;
  const progress = !source.paused && (job?.label || (verification.pending && "Verification queued…"));
  const visibility = verified?.job === revision ? verified : null;
  const causes = [...groups.values()];
  const issue =
    causes.find((g) => g.id === "supplier") ||
    causes.find((g) => g.id === "terms") ||
    causes.find(
      (g) => g.id === "mrp-setup" && g.title !== "Verified MRP needed",
    ) ||
    causes.find((g) => g.title !== "Verified MRP needed") ||
    causes[0];
  const [task, caption, reason, hint] = primaryAction({
    plan,
    operation,
    paused: source.paused,
    active: progress,
    error,
    pending: previewPending,
    missing,
    changed: changed || (canActivate && source.mrpAutomation?.mode !== "auto"),
    verified: visibility,
    saved: canActivate,
    draft: source.mrpDraftStatus === "complete",
    issue,
    enrolled: source.showPending,
    reply,
    syncPrice: source.syncPrice,
    connectionRequired,
    busy,
  });
  const confirming = ["publish", "activate", "save"].includes(task);
  const priceSetup = source.mrpAutomation ? "mrp-setup" : "prices";
  const reviewReply = task === "mrp-setup" && reply === "received" &&
    !previewPending && (!issue || issue.title === "Verified MRP needed");
  const evidenceTask = task === "mrp-setup" && !previewPending && !reviewReply &&
    missing > 0 && issue?.title === "Verified MRP needed";
  const showEvidence = evidenceTask || evidenceLink;
  const proceed = () => {
    if (task === "reload") {
      verify(null);
      action(async () => {
        await refresh();
        retry(reload + 1);
      });
      return;
    }
    if (confirming) return publish(task === "activate", task === "save");
    if (task === "fix") return fix();
    if (task === "product-review" && issue) {
      select(issue.title);
      search("");
      more(12);
    }
    if (task === "mrp-setup") return scroll(reviewReply ? "supplier-request" : priceSetup);
    scroll(task);
  };
  const readiness = active ? snapshot : plan?.salesReadiness;
  const found = (active ? null : plan?.catalogue?.found) ?? detail.total;
  const published = active ? detail.counts.active :
    (plan?.published ?? detail.counts.active) + rows.filter(r => r.catalogueOnly).length;
  const showActivation = !active && canActivateListings(source) &&
    (plan?.salesReadiness?.visible ?? published) > 0;
  const waiting = Math.max(0, found - (visibility?.count ?? published));
  const review = (filter) => {
    select(filter);
    search("");
    more(12);
    scroll("product-review");
  };
  const openGroup = (g) => {
    select(g.title);
    search("");
    more(12);
    if (g.id === "fix") fix();
    else if (g.id === "mrp-setup") scroll(priceSetup);
    else scroll(g.id === "review" ? "product-review" : g.id);
  };
  return (
    <section className="publication">
      <div className="pub-heading">
        <h2>{source.name}</h2>
        <span data-warning={!!(source.paused || connectionRequired || (!source.platform && !active) || (source.stale && !scanning))}>
          {source.paused
            ? "Paused"
            : scanning || (active && !found)
              ? "Discovering products"
              : !source.platform || source.stale || connectionRequired
                ? "Check connection"
                : "Connected"}
        </span>
      </div>
      <ImportStatus {...{ detail, busy, review, plan, token, request }} view={verification}
        go={scroll} verify={verifyAll} retry={retryFailures} />
      <div className="pub-totals">
        {[
          [found, "Imported"],
          [published ? (visibility?.offline ? "–" : visibility?.count ?? "…") : 0, "Visible"],
          [visibility?.offline || (published && !visibility) ? "–" : waiting, "Unpublished"],
        ].map(([n, s]) => (
          <div key={s}>
            <b data-unknown={!verification.checked}>{verification.checked ? n ?? "–" : "Not checked"}</b>
            {s}
          </div>
        ))}
      </div>
      {!active && source.awaitingPublication && plan?.mrp && found > 0 && (
        <div className="pub-totals">
          <div><b>{plan.mrp.priced}</b>Priced</div>
          <div><b>{plan.candidates}</b>Ready to publish</div>
          <div><b>{operation.previews}</b>Preview only</div>
        </div>
      )}
      {!active && visibility && !visibility.offline && (
        <div className="pub-totals">
          <div><b>{visibility.available}</b>Shoppable</div>
          <div><b>{visibility.sold}</b>Store sold out</div>
          <div><b>{visibility.count - visibility.available - visibility.sold}</b>Ordering paused</div>
        </div>
      )}
      {!active && rows.length > 0 && (
        <p className="pub-stock-note">
          <strong>Last brand stock report</strong> · {stock.in} in stock · {stock.partial} partly sold out · {stock.out} sold out · {stock.unknown} unknown.
          {" "}The brand reports stock even for preview listings. The store counts those listings as paused.
          {source.stale && " This report needs a refresh."}
        </p>
      )}
      <div className="pub-switches">
        {[
          [
            source.priceMode === "smart99"
              ? "Smart ₹99"
              : source.priceMode === "percentage"
                ? source.markup + "% markup"
                : "Brand pricing",
            !!source.priceMode,
          ],
          ["Auto publish", source.autoPublish],
          ["Stock sync", source.syncStock],
          ["Price sync", source.syncPrice],
        ].map(([title, on]) => (
          <div key={title}>
            {title}
            <b data-off={!on}>{on ? "On" : "Off"}</b>
          </div>
        ))}
      </div>
      {detail.scan && <CatalogueScan scan={detail.scan} pages={scanning ? job : null} stage={job?.stage} />}
      {!error && verification.checked && readiness && (
        <SalesReadiness report={readiness} task={task} paused={source.paused} checking={active}
          openPrices={evidenceTask && !locked ? () => scroll("prices") : null}
          reviewPrices={plan?.rows.length ? () => scroll("product-review") : null}
          draft={changed || source.mrpDraftStatus === "complete"}
          reviewReply={reviewReply} previewPending={previewPending} />
      )}
      <div id="publish-action" aria-live="polite">
        {job && (
          <div className="pub-job" role="status">
            {!detail.scan && (<>
              <div>
                <strong>{job.stage}</strong>
                <span>
                  {job.checked}
                  {job.expected && " of " + job.expected} checked
                  {job.percent != null && " · " + job.percent + "%"}
                </span>
              </div>
              <progress
                aria-label={scanning ? "Catalogue pages checked" : "Products checked"}
                value={job.expected ? job.checked : undefined}
                max={job.expected || 1}
              />
            </>)}
            <span>
              {latest.mode === "activate" ? (
                <ActivationCounts job={latest} />
              ) : latest.mode === "prepare" ? (
                <>
                  {latest.discovered > 0
                    ? count(latest.mrpVerified) + " verified · " + count(latest.mrpMissing) + " missing MRP"
                    : "MRP results pending"}
                </>
              ) : scanning && source.awaitingPublication ? (
                <>{latest.discovered ?? 0} products found · {latest.review ?? 0} held for review</>
              ) : (
                <>
                  {latest.published ?? 0} activated · {latest.previews ?? 0} previews · {latest.updated ?? 0}{" "}
                  updated · {latest.review ?? 0} held
                  {latest.repaired > 0 &&
                    " · " + latest.repaired + " recovered"}
                </>
              )}
            </span>
            {problems && <small className="pub-problems">{problems}</small>}
            {latest.scanError && <small>{latest.scanError}</small>}
            {!source.paused && (
              <small>
                You can close this page. GymDrobe saves progress on the server.
              </small>
            )}
          </div>
        )}
        {!active && lastActivation && <ActivationReceipt job={lastActivation} />}
        {!active && latest?.mode !== "activate" && problems && (
          <small className="pub-problems" role="status">Last check · {problems}</small>
        )}
        {!active && outcome?.mode === "publish" && !connectionRequired && (
          <small role="status">
            Last request · {outcome.published || 0} activated · {outcome.previews || 0} new previews
          </small>
        )}
        {!active && published > 0 && visibility && (visibility.offline || visibility.count < published) && (
          <p role="status">{visibility.offline ? "Store visibility could not be checked." : `${published - visibility.count} active listings still need a store visibility check.`}</p>
        )}
        {error && <p role="alert">{error}</p>}
        {reason && verification.checked && !(evidenceTask && plan?.salesReadiness?.missingVariants > 0) && (
          <div className="pub-prompt">
            {evidenceTask && <h3>Waiting for official MRP evidence</h3>}
            <strong>{reason}</strong>
            {hint && <small>{hint}</small>}
          </div>
        )}
        {showActivation && (
          <div className="pub-live" id="live-verification">
            <button type="button" className="pub-primary" disabled={locked}
              aria-describedby="live-verification-scope" onClick={activateEligible}>
              Verify and Activate Eligible Products
            </button>
            <small id="live-verification-scope">
              Recheck stock, prices and official MRPs for approved listings using saved settings.
              Eligible variants can go on sale immediately. Drafts and unpublished products stay unchanged.
            </small>
          </div>
        )}
        {task === "publish" && !operation.selected && plan.ready && (
          <small>
            {!source.contentApproved && "Publish only if you have rights to display this content. "}
            {operation.previews === 0 && "Permitted items awaiting verification may appear as previews. "}
            {approveWaiting && "Eligible products will go live automatically. Hidden items stay private."}
          </small>
        )}
        {reviewReply && (
          <small>A price list is available in Advanced Settings for review.</small>
        )}
        {confirming && plan && (
          <>
            {changed && (
              <small>
                {form.mrps &&
                  form.mrps.split("\n").length + " supplier prices matched. "}
                Your changes will be saved for this brand.
              </small>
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
                          {row.name}{" "}
                          {row.price !== row.current && (
                            <span>
                              · {money(row.current)} → {money(row.price)}
                            </span>
                          )}
                          {row.variants
                            .filter((v) => v.current != null)
                            .map((v) => (
                              <small key={v.key}>
                                {v.option || v.sku} · {money(v.current)} →{" "}
                                {money(v.price)}
                              </small>
                            ))}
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
          </>
        )}
        {showEvidence && <MissingEvidence sourceId={source.id} token={token} request={request}
          deepLink={evidenceLink} openPrices={() => scroll("prices")} />}
        {evidenceTask || (!verification.checked && !active && !source.paused && !error) ? null : task === "store" || task === "supplier" ? (
          <Link
            className="pub-primary"
            to={task === "store" ? store : "/admin/suppliers"}
          >
            {caption}
          </Link>
        ) : (
          <button
            className="pub-main pub-primary"
            disabled={task === "busy" || (confirming && !operation.authorized)}
            onClick={proceed}
          >
            {caption}
          </button>
        )}
        {!showEvidence && !locked && !error && missing > 0 && (task !== "mrp-setup" || reviewReply || source.mrpAutomation) && (
          <button className="pub-prices" onClick={() => scroll("prices")}>
            {source.mrpAutomation ? "Upload or connect a supplier price list" : "Upload a supplier price list"}
          </button>
        )}
        {task !== "store" && published > 0 && (
          <Link to={store}>View Products on Store →</Link>
        )}
      </div>
      <details id="brand-advanced">
        <summary>Advanced Settings</summary>
        <Link className="pub-operations" to={"/admin/operations?brand=" + encodeURIComponent(source.id)}>
          Manage supplier purchasing and spending limits →
        </Link>
        {message && <p role="status">{message}</p>}
        <small>
          {source.importNew
            ? "Import new products on sync."
            : "New product discovery off."}{" "}
          {source.releaseWhenReady && source.autoPublish
            ? "Automatically publish waiting products once all checks pass."
            : "Waiting products require approval before publishing."}
        </small>
        {!active && latest?.scanError && <p role="alert">{latest.scanError}</p>}
        {!active && outcome && !connectionRequired && (
          <p className="pub-receipt" role="status">
            Last {outcome.mode === "sync" ? "sync" : "request"} only ·{" "}
            {outcome.published || 0} activated · {outcome.previews || 0} new previews
            {" · "}
            {outcome.review || 0} awaiting verification in that run
            {problems && " · " + problems}
            {outcome.repaired != null &&
              " · " + outcome.repaired + " recovered"}
            {outcome.updated > 0 ? " · " + outcome.updated + " updated" : ""}
            {outcome.skipped > 0
              ? " · " + outcome.skipped + " unchanged"
              : ""}
            {outcome.outOfScope > 0 &&
              " · " + outcome.outOfScope + " outside this run"}
            <br />
            Current catalogue · {published} published · {waiting} waiting
          </p>
        )}

        {published > 0 && !active && (
          <small role="status">
            {visibility
              ? visibility.offline
                ? "Could not verify public visibility. Check the store link."
                : visibility.count +
                  " of " +
                  visibility.total +
                  " imported products found in the public catalogue."
              : "Checking the public catalogue…"}
          </small>
        )}
        {plan && groups.size > 0 && (
          <div className="pub-issues">
            <h3>
              {plan.candidates
                ? "Remaining issues"
                : "What needs your attention"}
            </h3>
            <small>One product can need several checks.</small>
            {[...groups.values()].map((g) => (
              <div key={g.title}>
                <button type="button" className="pub-group-filter" onClick={() => review(g.title)}>
                  {g.keys.size} · {g.title}
                </button>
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
          onStatus={setReply}
          key={source.id}
          source={source}
          plan={plan}
          request={request}
          token={token}
          locked={locked}
          mrps={form.mrps}
          onPreview={(mrps) => {
            update({ mrps });
            back();
          }}
        />
        {source.mrpAutomation && (
          <MrpAutomation
            key={source.mrpAutomation.confirmedAt || "auto"}
            source={source}
            plan={plan}
            locked={locked}
            verify={verifyAll}
            showActivation={showActivation}
            go={scroll}
          />
        )}
        {canActivate && task !== "activate" && (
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
              Review manual listings outside this import (
              {plan.catalogueAlerts.length})
            </summary>
            <p>
              A matching brand or name alone doesn’t prove two products are duplicates.
              Compare the product IDs, colours and sizes before linking. Manual listings stay unchanged.
            </p>
            {plan.catalogueAlerts.map((item, i) => (
              <p key={item.id + "-" + i}>
                <Link to={"/product/" + item.id}>{item.name}</Link> ·{" "}
                {item.reason}
              </p>
            ))}
          </details>
        )}

        <details id="terms">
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
            ...(source.priceMode !== "smart99" ||
            source.pricingBasis !== "retail"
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
          {!picked.length && form.autoPublish && (
            <label className="pub-check">
              <input
                type="checkbox"
                checked={!!form.releaseWhenReady}
                disabled={busy}
                onChange={(e) => update({ releaseWhenReady: e.target.checked })}
              />
              Publish waiting products automatically once all checks pass.
              Manually hidden products stay private.
            </label>
          )}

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
                      onChange={(e) =>
                        update({ ceilingProfit: e.target.value })
                      }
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
          <button onClick={back}>Review brand changes</button>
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
            replaces your unsaved prices. For the shared MRP form, use only
            manufacturer-confirmed amounts covering all variants. The preview
            matches current variant IDs. Review and apply each file before uploading another.
          </small>
          {form.mrps && (
            <button onClick={() => update({ mrps: "" })}>Clear upload</button>
          )}
        </details>
        <div className="pub-diagnose">
          <button disabled={locked} className="pub-secondary" onClick={fix}>
            Refresh catalogue preview
          </button>
          <small>
            Refresh missing details from the brand for review. Live prices and
            publication stay unchanged.
          </small>
        </div>
        {children}
        {plan && (
          <section id="product-review" tabIndex={-1} aria-label="Product price review">
            <div className="pub-ready-head">
              <h3>Products · {visible.length}</h3>
              {plan.mrp?.missingVariants > 0 &&
                <button type="button" className="pub-secondary" onClick={() => scroll("prices")}>
                  Add official prices
                </button>}
            </div>
            <p className="pub-caption">
              Quotes and MRP checks use preview settings. Shoppable counts use saved listings.
              A brand comparison price alone cannot verify MRP.
            </p>
            <div className="pi-fields">
              <input
                aria-label="Search products"
                placeholder="Product, SKU or variant ID"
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
                    "Fully verified",
                    "Published",
                    "Ordering paused",
                    "Attention",
                    "Out of stock",
                    ...(plan.mrp?.missingVariants > 0 ? ["Verified MRP needed"] : []),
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
              <button onClick={back}>Review {picked.length} selected</button>
            )}
            <div className="pub-grid">
              {visible.slice(0, limit).map((r) => (
                <article key={r.key}>
                  <div className="pub-product-head">
                    {r.image && <img loading="lazy" referrerPolicy="no-referrer" src={r.image} alt="" />}
                    <div>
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
                    </div>
                  </div>
                  <ImportOptionPrices row={r} query={q} />
                </article>
              ))}
            </div>
            {visible.length > limit && (
              <button onClick={() => more(limit + 24)}>
                Show more products
              </button>
            )}
          </section>
        )}
      </details>
    </section>
  );
}
