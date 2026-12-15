// Count previous supplier observations independently of public ordering holds.
// A product with only some sold sizes belongs to the partial bucket once.
export function observedStock(rows) {
  const counts = { in: 0, out: 0, partial: 0, unknown: 0 };
  for (const row of rows) {
    const state = ["in", "out", "partial"].includes(row.stock) ? row.stock : "unknown";
    counts[state]++;
  }
  return counts;
}

// Only persisted authorizations count here. An edited preview can never
// authorize a live repair. The server also checks supplier and listing scope.
export function canActivateListings(source) {
  return Boolean(source?.id && Number.isSafeInteger(source.revision) && source.revision >= 0 &&
    source.autoPublish === true && source.releaseWhenReady === true && source.repairEnabled === true &&
    source.syncStock === true && source.syncPrice === true && source.contentApproved === true &&
    !source.paused && !source.awaitingPublication);
}

// Only an unexpired server preview can authorize changes. Never use a job's
// incremental counters to decide how many listings are still waiting.
export function publicationAction(plan, form, selected = [], approval = "", approveWaiting = false) {
  const count = selected.length || plan?.candidates || 0;
  const waiting =
    plan?.rows.filter((row) => !row.published && !row.protected && !row.excluded && row.issues.length).length || 0;
  const releasing = !!(
    form.autoPublish &&
    (form.releaseWhenReady || approveWaiting) &&
    !selected.length
  );
  const authorized =
    !plan?.liveChange || (!!plan?.token && approval === plan.token);
  const retryable = plan?.catalogue?.retryable || 0;
  const previews = plan?.ready && !selected.length ? plan.rows.filter(row =>
    !row.published && !row.catalogueOnly && !row.protected && !row.excluded &&
    row.previewCandidate
  ).length : 0;
  const submit = !!(
    plan?.token &&
    authorized &&
    (count || previews || retryable || (waiting && releasing))
  );
  const label = selected.length
    ? `Publish selected (${count})`
    : "Publish All Products to Store";
  return {
    count,
    previews,
    waiting,
    submit,
    releasing,
    authorized,
    retryable,
    label,
    selected: selected.length > 0,
  };
}

export function primaryAction({
  plan,
  operation,
  paused,
  active,
  error,
  pending,
  missing,
  changed,
  verified,
  saved,
  draft,
  issue,
  enrolled,
  reply,
  syncPrice,
  connectionRequired,
  busy,
}) {
  if (active || busy) return ["busy", active || "Checking products…"];
  if (paused) return ["advanced", "Resume Connection", "This brand is paused."];
  if (error) return ["reload", "Refresh Review"];
  if (!plan) return ["busy", "Checking products…"];
  if (pending)
    return [
      "mrp-setup",
      "Check Price Source",
      "The supplier price check needs attention before publishing.",
    ];
  const { count, waiting, retryable, releasing, label } = operation;
  if (!plan.rows.length && connectionRequired)
    return ["catalogue-connection", "Connect Brand Catalogue",
      "This brand requires a catalogue connection.",
      "Connect one authorized feed or API for the whole brand."];
  if (!plan.rows.length)
    return [
      "advanced",
      "Review Connection",
      "No products found yet. Check the brand website and connection.",
    ];
  if (!changed && !operation.selected && operation.previews) {
    return ["publish", label, operation.previews + " can appear while checks continue.",
      "Only approved retail prices are shown. Ordering stays off until verified."];
  }
  if (count) {
    const rest = plan.rows.length - (plan.published || 0) - count;
    return [
      "publish",
      label,
      `${count} ready to publish.${!operation.selected && retryable ? " We’ll recheck " + retryable + " more." : rest > 0 ? " " + rest + " will stay unpublished for now." : ""}`,
    ];
  }
  if (retryable)
    return [
      "publish",
      label,
      `Recheck ${retryable} with recoverable issues and publish any that pass.`,
    ];
  if (changed && !pending && (!draft || saved || (releasing && waiting))) {
    if (waiting && releasing && operation.submit)
      return [
        "publish",
        label,
        "Publish waiting items when checks pass. Manually hidden items stay private.",
      ];
    return [
      draft ? "activate" : "save",
      "Save Brand Settings",
      "Apply your changes to this brand. This step won’t publish waiting products.",
    ];
  }
  if (issue?.id === "supplier" || issue?.id === "terms")
    return [issue.id, issue.cta, issue.title + "."];
  if (missing && (!issue || issue.title === "Verified MRP needed")) {
    const why = `${missing} ${missing === 1 ? "product needs" : "products need"} a verified maximum retail price (MRP) before customers can order.`;
    if (releasing && !enrolled)
      return ["publish", label, why, "One click checks every product. No supplier message will be sent."];
    return [
      "mrp-setup",
      reply === "received" ? "Review Supplier Prices" : "Add Verified Prices",
      why,
      syncPrice === false
        ? "Price sync is off. Supply one verified price list for the brand."
        : "GymDrobe automatically rechecks supported official product pages when scheduled. A completed scan alone cannot confirm a missing MRP.",
    ];
  }
  if (issue)
    return [
      issue.id === "review" ? "product-review" : issue.id,
      issue.cta,
      issue.title + ".",
    ];
  // Store visibility includes previews. Only fall back to the store link
  // after checking whether the merchant can resolve a purchasing hold.
  const allVisible = verified && !verified.offline &&
    verified.count === verified.total && verified.total === plan.rows.length;
  if (!changed && allVisible && verified.previews)
    return ["store", "View Products on Store", verified.previews + " visible with ordering paused. Review the blockers in Advanced Settings."];
  if (waiting)
    return [
      "product-review",
      "Review Waiting Products",
      "Check the remaining product requirements.",
    ];
  if (allVisible)
    return [
      "store",
      "View Products on Store",
      "All imported products are visible in the store.",
    ];
  if (verified)
    return [
      "reload",
      "Check Store Again",
      verified.offline
        ? "Could not check public visibility."
        : `Only ${verified.count} of ${verified.total} active products could be found in the store.`,
    ];
  return ["busy", "Checking store visibility…"];
}

// Page lookups happen before product validation. A skipped URL has no product
// row to fail, and job.skipped counts already known products separately.
export function importProblems(job) {
  if (!job) return "";
  const problems = [];
  const skipped = job.discoverySkipped;
  if (skipped > 0) {
    const reasons = job.discoveryReasons || {};
    const details = [
      ["http404", "without product data (404)"],
      ["policy", "excluded by site policy"],
      ["specialProduct", "with unsupported product types"],
      ["media", "without photographs"],
      ["identity", "with unclear identities"],
      ["currency", "with currency issues"],
      ["priceMismatch", "with conflicting prices"],
      ["variant", "with unverified variants"],
      ["unverifiedOffer", "with unverified offers"],
      ["invalidResponse", "with unreadable responses"],
    ].flatMap(([key, text]) => reasons[key] > 0 ? [`${reasons[key]} ${text}`] : []);
    const entries = skipped === 1 ? "entry" : "entries";
    if (reasons.http404 === skipped) {
      problems.push(`${skipped} sitemap ${entries} skipped because product data was unavailable (404)`);
    } else {
      problems.push(`${skipped} sitemap ${entries} skipped`);
      if (details.length) problems.push(details.join(", "));
    }
  }
  if (job.failed > 0)
    problems.push(`${job.failed} product ${job.failed === 1 ? "check" : "checks"} failed`);
  return problems.join(" · ");
}

// "discovered" counts distinct records examined by this job. A previous scan's
// catalogue size is never an expected total for a later supplier response.
export function listingProgress(job, source) {
  const sitemap = job.discoveryMethod === "sitemap";
  const checked = (job.discovered ?? 0) + (sitemap ? job.discoverySkipped || 0 : 0);
  const expected =
    Number.isSafeInteger(job.expected) &&
    job.expected > 0 &&
    checked <= job.expected
      ? job.expected
      : null;
  const verify = job.mode === "prepare";
  const activate = job.mode === "activate";
  const listing = ["import", "publish"].includes(job.mode);
  const stage =
    source.paused || job.status === "paused"
      ? "Paused"
      : job.attempts && job.scanError
        ? "Waiting to retry"
        : sitemap
          ? checked ? "Checking product pages" : "Finding products in the official sitemap…"
        : job.status === "queued" && !checked
          ? "Queued"
          : activate
            ? "Checking prices and stock on approved listings"
          : job.existingOnly
            ? "Rechecking saved products"
            : job.mode === "sync"
              ? "Checking source updates"
              : job.mode === "retry"
                ? "Retrying failed checks"
                : verify
                  ? "Checking supplier data"
                  : checked
                    ? "Processing the catalogue"
                    : "Checking the brand website";
  return {
    label: activate ? "Verifying and activating eligible products…" :
      (job.mode === "import" || sitemap) && source.awaitingPublication ? "Importing Products…" : listing
      ? "Publishing Products…"
      : verify && source.mrpDraftStatus === "pending"
        ? "Verifying MRPs"
        : verify
          ? "Refreshing product details…"
          : "Checking the catalogue…",
    checked,
    expected,
    percent: expected ? Math.floor((100 * checked) / expected) : null,
    stage,
  };
}
