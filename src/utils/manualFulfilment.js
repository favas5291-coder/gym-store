import { normalizeCourierUrl } from "./courierTracking.js";

const amounts = ["purchaseAmount", "shippingCost", "expenses"];
const editable = [
  "supplierOrderNumber",
  ...amounts,
  "courier",
  "trackingNumber",
  "trackingUrl",
  "dispatchDate",
  "expectedDeliveryDate",
];

export const filters = {
  open: "Open",
  urgent: "Urgent",
  completed: "Completed",
  all: "All",
};

export function purchaseDraft(item) {
  const status =
    item.status === "Awaiting purchase" &&
    item.allowedStatuses.includes("Purchased")
      ? "Purchased"
      : item.status;
  return Object.fromEntries([
    ["status", status],
    ...editable.map((k) => [
      k,
      String(item[k] ?? "").slice(0, k.endsWith("Date") ? 10 : undefined),
    ]),
  ]);
}

// Only the changed receipt and dispatch fields leave this form. Source URLs,
// detected prices, delivery details and payment totals must never be editable.
export function purchaseUpdate(item, draft) {
  if (!item.allowedStatuses.includes(draft.status))
    throw Error("Refresh this order to check the available statuses.");
  const previous = purchaseDraft(item);
  const patch = { version: item.version, status: draft.status };
  if (item.receiptOnly && draft.status === "Purchased") {
    if (draft.receiptConfirmed !== true)
      throw Error("Confirm the existing supplier receipt for this exact item.");
    patch.receiptConfirmed = true;
  }
  for (const key of editable) {
    const value = String(draft[key] ?? "").trim();
    if (value === previous[key]) continue;
    if (!value)
      throw Error("Keep the recorded details or enter a replacement.");
    if (amounts.includes(key)) {
      if (
        !/^\d{1,8}(\.\d{1,2})?$/.test(value) ||
        (key === "purchaseAmount" && Number(value) <= 0)
      )
        throw Error("Enter valid rupee amounts with up to two decimal places.");
      patch[key] = Number(value);
    } else
      patch[key] = key === "trackingUrl" ? normalizeCourierUrl(value) : value;
  }
  if (
    draft.status === "Purchased" &&
    (!draft.supplierOrderNumber.trim() || !(Number(draft.purchaseAmount) > 0))
  )
    throw Error("Enter the brand order number and purchase amount.");
  if (
    draft.status === "Shipped" &&
    (!draft.courier.trim() ||
      !draft.trackingNumber.trim() ||
      !draft.dispatchDate)
  )
    throw Error("Enter the courier, tracking number and dispatch date.");
  if (
    draft.dispatchDate &&
    draft.expectedDeliveryDate &&
    draft.expectedDeliveryDate < draft.dispatchDate
  )
    throw Error("Expected delivery cannot be earlier than dispatch.");
  return patch;
}

export function productLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password)
      return url.href;
  } catch {
    /* Missing and invalid origin links stay disabled. */
  }
  return "";
}

export function purchaseQuery(search) {
  const orderId = search.get("orderId")?.trim();
  const requested = search.get("filter");
  const page = Number(search.get("page"));
  const params = new URLSearchParams({
    filter: Object.hasOwn(filters, requested)
      ? requested
      : orderId
        ? "all"
        : "open",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  });
  if (orderId) params.set("orderId", orderId);
  return params;
}

export function problemStatuses(item) {
  return (item.allowedStatuses || []).filter(status => [
    "Supplier stock issue", "Supplier price changed", "Cancellation requested",
    "Delivery issue", "Return requested",
  ].includes(status));
}

export function optionText(item) {
  return [
    item.size && (item.sizeLabel || "Size") + " · " + item.size,
    item.color && (item.colorLabel || "Colour") + " · " + item.color,
    item.quantity && "Qty " + item.quantity,
  ].filter(Boolean).join(" / ");
}

// The server approves the exact destination for this operator. Never rebuild
// a partner link in the client or fall back to another option when it changes.
export function purchaseLink(item) {
  if (item?.assignedToMe !== true || item.receiptOnly || typeof item.sourceDomain !== "string" ||
      !Number.isSafeInteger(item.version) || item.purchasedAt ||
      !item.allowedStatuses?.includes("Purchased")) return "";
  const value = productLink(item.sourceUrl);
  if (!value) return "";
  const url = new URL(value);
  if (url.hostname !== item.sourceDomain.toLowerCase() || url.port || url.hash ||
      url.pathname === "/" || /[\u0000-\u001f\\]/u.test(item.sourceUrl)) return "";
  for (const key of url.searchParams.keys()) {
    if (/token|phone|address|email|customer|order[_-]?id|password|secret|session|auth/i.test(key)) return "";
  }
  const variants = [...url.searchParams].filter(([key]) => /^(variant|variant_id|variation_id)$/i.test(key));
  const identifier = String(item.variantId || "").replace(/^gid:\/\/shopify\/ProductVariant\//, "");
  if (variants.some(([, value]) => !identifier || value !== identifier) ||
      new Set(variants.map(([key]) => key.toLowerCase())).size !== variants.length) return "";
  return value;
}
