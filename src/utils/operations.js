// Amounts in the operations and purchasing APIs are always in paise.
const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
export const formatPaise = (value) =>
  Number.isSafeInteger(value) ? money.format(value / 100) : "Unconfirmed";

// Roles can share a worker. Count the roles reporting activity, never infer a
// headcount from process IDs or treat a missing signal as a running worker.
export function roleStatus(role, asOf = Date.now()) {
  const heartbeat = Date.parse(role.heartbeat);
  if (["Active", "Processing"].includes(role.status) && !Number.isFinite(heartbeat))
    return "No recent signal";
  if (["Active", "Processing", "Monitoring"].includes(role.status) && role.validUntil != null &&
      (!Number.isFinite(heartbeat) || !(Date.parse(role.validUntil) > asOf)))
    return "No recent signal";
  return role.status || "Unknown";
}

export async function fetchReport(base, token, period, format, signal) {
  const mime = {
    pdf: "application/pdf",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }[format];
  if (!token || !["today", "week", "month", "year", "briefing"].includes(period) || !["xlsx", "pdf"].includes(format))
    throw Error("Invalid report request");
  const response = await fetch(base + "operations/export?" + new URLSearchParams({ period, format }), {
    headers: { Authorization: "Bearer " + token, Accept: mime },
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== mime)
    throw Error("Could not retrieve report");
  const report = await response.blob();
  if (!report.size) throw Error("Empty report");
  return report;
}

export const limits = [
  ["perOrderPaise", "Maximum per order", 1],
  ["dailyPaise", "Daily spending limit", 1],
  ["minContributionPaise", "Minimum contribution", 1],
  ["maxShippingPaise", "Maximum shipping", 0],
  ["expensesPaise", "Other expenses per line", 0],
];

function parseAmounts(draft, fields, maximum) {
  const body = {};
  for (const [name, label, minimum = 0] of fields) {
    const value = String(draft[name] ?? "").trim();
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(value)) {
      throw Error(label + " needs an amount in rupees with up to two decimal places.");
    }
    const [whole, fraction = ""] = value.split(".");
    const paise = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
    if (paise < minimum || paise > maximum) {
      throw Error(label + " must be between " + formatPaise(minimum) + " and " + formatPaise(maximum) + ".");
    }
    body[name] = paise;
  }
  return body;
}

export function purchasingPolicy(draft) {
  const body = parseAmounts(draft, limits, 1e9);
  if (body.dailyPaise < body.perOrderPaise)
    throw Error("The daily limit must cover at least one maximum order.");
  if (draft.approved !== true) throw Error("Confirm the terms and spending limits for this brand.");
  return { ...body, enabled: true, approved: true };
}

export function purchaseStatus(snapshot) {
  if (!snapshot) return "Status unavailable";
  if (snapshot.paused) return "Paused";
  if (!snapshot.liveEnabled) return "Live spending off";
  const n = snapshot.brands.filter((brand) => brand.enabled).length;
  return n ? n + (n === 1 ? " brand enabled" : " brands enabled") : "No brands enabled";
}

export const costs = [
  ["gatewayPaise", "Payment gateway fees"],
  ["taxPaise", "Taxes"],
  ["returnShippingPaise", "Return shipping"],
  ["otherPaise", "Other expenses"],
  ["reimbursementPaise", "Supplier reimbursement received"],
];

export function expenseReceipt(draft, entry) {
  if (!entry.canConfirmExpenses || !entry.evidenceVersion)
    throw Error("Refresh the ledger to confirm this order.");
  const reference = String(draft.reference || "").trim();
  if (!/^[a-zA-Z0-9._/-]{6,100}$/.test(reference))
    throw Error(
      "Use a 6–100 character receipt ID with letters, digits, dots, hyphens, underscores or slashes.",
    );
  const body = parseAmounts(draft, costs, 1e10);
  if (
    body.reimbursementPaise > 0 &&
    (!(entry.refunds > 0 || entry.returned || entry.cancelled) ||
      body.reimbursementPaise > entry.purchases + entry.shipping)
  )
    throw Error("Check the refund and the supplier reimbursement.");
  return { ...body, reference, evidenceVersion: entry.evidenceVersion };
}
