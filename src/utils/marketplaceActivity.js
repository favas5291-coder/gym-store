import { scanView } from "./scanProgress.js";

export const periods = {
  today: "Today", yesterday: "Yesterday", "7d": "Last 7 days",
  "30d": "Last 30 days", custom: "Custom dates",
};

// Use the same calendar day as the reporting API even on a device outside India.
export function indiaDate(ms = Date.now()) {
  return new Date(ms + 330 * 60000).toISOString().slice(0, 10);
}

export function rangeError({ period, from, to }, today = indiaDate()) {
  if (period !== "custom") return "";
  if (![from, to].every(day => /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day)))
    return "Choose a start and end date.";
  if (from > to) return "The end date must be on or after the start date.";
  if (to > today) return "Choose dates through today in India.";
  return Date.parse(to) - Date.parse(from) > 365 * 86400000
    ? "Choose at most 366 days." : "";
}

export function activityQuery({ brand, period, from, to, active, search, method, restriction, job }) {
  const params = new URLSearchParams({ period });
  if (brand) params.set("brand", brand);
  if (active) params.set("active", "1");
  if (search?.trim()) params.set("search", search.trim());
  if (method) params.set("method", method);
  if (restriction) params.set("restriction", restriction);
  if (job) params.set("job", job);
  if (period === "custom") {
    params.set("from", from);
    params.set("to", to);
  }
  return params.toString();
}

export function workerStatus(worker, asOf) {
  if (worker.status === "Off") return "Off";
  const age = Date.parse(asOf) - Date.parse(worker.heartbeat);
  if (!Number.isFinite(age) || age > 90000) return "No recent signal";
  return worker.status || "Unknown";
}

// A running scan can have inspected every record while publication is pending.
export function jobView(job) {
  const view = scanView({
    ...job, complete: job.state === "completed" && job.active === false,
    inspectedProducts: job.inspected, expectedProducts: job.expected,
    productsPerMinute: job.speed,
  });
  if (job.mode === "import") return { ...view, title: "Catalogue import" };
  if (job.mode === "sync") return { ...view, title: "Scheduled sync" };
  return view;
}

// Show only jobs eligible to run. A scheduled retry is not queue congestion.
export function oldestReadyJob(jobs, asOf) {
  const now = Date.parse(asOf);
  let result = null;
  for (const job of jobs) {
    const at = Date.parse(job.queuedAt);
    if (Number.isFinite(at) && at <= now && (!result || at < result.at))
      result = { at, name: job.name, seconds: Math.floor((now - at) / 1000) };
  }
  return result;
}
