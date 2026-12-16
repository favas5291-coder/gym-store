// A supplier-page checkpoint can precede pricing and publication. Only a
// terminal, successful server result is evidence that the scan completed.
const states = {
  queued: "Queued", running: "Running", retrying: "Retrying", interrupted: "Interrupted",
  partial: "Partial scan", failed: "Failed", unchanged: "Source unchanged",
  idle: "No scan yet", paused: "Paused",
};
const titles = {
  activate: "Live verification", prepare: "Settings preview",
  publish: "Publication check", retry: "Product recheck",
};
const measured = n => Number.isSafeInteger(n) && n >= 0;
const rate = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

export function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return "<1s";
  const s = Math.floor(ms / 1000);
  if (s < 60) return s + "s";
  if (s < 3600) return Math.floor(s / 60) + "m " + (s % 60) + "s";
  return Math.floor(s / 3600) + "h " + Math.floor((s % 3600) / 60) + "m";
}

export function scanView(scan, pages) {
  const complete = scan.state === "completed" && scan.active === false && scan.complete === true;
  const title = titles[scan.mode] || "Catalogue scan";
  const status = complete ? "Completed" : states[scan.state] || "Status unknown";
  const running = scan.active === true && scan.state === "running";
  const checked = pages ? pages.checked : scan.inspectedProducts;
  const total = pages ? pages.expected : scan.expectedProducts;
  const known = measured(checked) && measured(total) && total > 0 && checked <= total;
  const percent = known && (complete || (checked < total && running))
    ? Math.floor(100 * checked / total) : null;
  const speed = scan.productsPerMinute;
  const eta = scan.etaSeconds;
  return {
    title, status, complete, percent, checked, expected: known ? total : null,
    elapsed: duration(scan.elapsedMs),
    speed: Number.isFinite(speed) && speed > 0 ? (speed < .1 ? "<0.1" : rate.format(speed)) + " products/min" : null,
    eta: running && known && checked < total && Number.isFinite(eta) && eta > 0 ? duration(eta * 1000) : null,
  };
}

// Polling only replaces telemetry for the same job. Fetch the complete
// source, authorizations and listing totals at every job or settings change.
export function updateProgress(detail, response) {
  const prior = detail.jobs[0];
  const { scan, job, revision } = response;
  if (!response.success || !scan || detail.source.revision !== revision) return null;
  // Pending follow-ups may hand off between jobs without changing the latest
  // job's status. Refresh settings and the price preview on that boundary.
  if (!!detail.verification?.pending !== !!response.verification?.pending) return null;
  if (response.verification) detail = { ...detail, verification: response.verification };
  if (!!detail.source.paused !== (scan.state === "paused")) return null;
  if (!prior && !job && !scan.id) return { ...detail, scan };
  if (!prior || !job || prior._id !== job._id || scan.id !== job._id || prior.active !== job.active ||
      job.active !== scan.active || (!job.active && job.status !== prior.status))
    return null;
  if (!job.active) return { ...detail, scan };
  // Polling omits history. Keep it available but drop resolved scan errors.
  const latest = { ...prior, ...job, scanError: job.scanError };
  return { ...detail, scan, jobs: [latest, ...detail.jobs.slice(1)] };
}
