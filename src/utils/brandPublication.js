// Only an unexpired server preview can authorize changes. Never use a job's
// incremental counters to decide how many listings are still waiting.
export function publicationAction(plan, form, selected = [], approval = "") {
  const count = selected.length || plan?.candidates || 0;
  const waiting =
    plan?.rows.filter((row) => !row.published && row.issues.length).length || 0;
  const releasing = !!(
    form.autoPublish &&
    form.releaseWhenReady &&
    !selected.length
  );
  const authorized =
    !plan?.liveChange || (!!plan?.token && approval === plan.token);
  const retryable = plan?.catalogue?.retryable || 0;
  const submit = !!(
    plan?.token &&
    authorized &&
    (count || retryable || (waiting && releasing))
  );
  const label = selected.length
    ? `Publish selected (${count})`
    : count
      ? `Publish Remaining Products (${count})`
      : retryable
        ? "Fix & Publish"
        : "Save Automatic Publishing";
  return {
    count,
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
  reply,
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
  if (!plan.rows.length)
    return [
      "advanced",
      "Review Connection",
      "No products found yet. Check the brand website and connection.",
    ];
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
    if (waiting && releasing)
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
  if (missing && reply === "received")
    return [
      "supplier-request",
      "Review Supplier Prices",
      "Your supplier has replied. Check the prices before publishing.",
    ];
  if (missing && reply === "waiting")
    return [
      "supplier-request",
      "View Supplier Request",
      "Waiting for your supplier to confirm maximum retail prices.",
    ];
  if (
    missing &&
    (!issue ||
      issue.id !== "mrp-setup" ||
      issue.title === "Verified MRP needed")
  ) {
    return [
      "supplier-request",
      "Connect Supplier Prices",
      `${missing} ${missing === 1 ? "product needs" : "products need"} a confirmed maximum retail price (MRP).`,
      "One private request covers every missing price. You choose when to share it." +
        (enrolled ? " Approved prices are checked automatically." : ""),
    ];
  }
  if (issue)
    return [
      issue.id === "review" ? "product-review" : issue.id,
      issue.cta,
      issue.title + ".",
    ];
  if (waiting)
    return [
      "product-review",
      "Review Waiting Products",
      "Check the remaining product requirements.",
    ];
  if (
    verified &&
    !verified.offline &&
    verified.count === verified.total &&
    verified.total === plan.rows.length
  )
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

// "discovered" counts distinct records examined by this job. A previous scan's
// catalogue size is never an expected total for a later supplier response.
export function listingProgress(job, source) {
  const checked = job.discovered ?? 0;
  const expected =
    Number.isSafeInteger(job.expected) &&
    job.expected > 0 &&
    checked <= job.expected
      ? job.expected
      : null;
  const verify = job.mode === "prepare";
  const listing = ["import", "publish"].includes(job.mode);
  const stage =
    source.paused || job.status === "paused"
      ? "Paused"
      : job.attempts && job.scanError
        ? "Waiting to retry"
        : job.status === "queued" && !checked
          ? "Queued"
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
    label: listing
      ? "Listing Products…"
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
