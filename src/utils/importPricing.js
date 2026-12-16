// The admin preview uses rupees. Reject malformed amounts rather than showing ₹0.
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR",
  minimumFractionDigits: 0, maximumFractionDigits: 2 });

function paise(value) {
  if (!["string", "number"].includes(typeof value) || !/^\d+(?:\.\d{1,2})?$/.test(String(value))) return null;
  const amount = Math.round(Number(value) * 100);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

export function amount(value) {
  const n = paise(value);
  return n == null ? "Unknown" : currency.format(n / 100);
}

export function optionId(option) {
  return option.key && option.key !== "v_undefined" ? option.key.replace(/^v_/, "") : "";
}

export const matchesOption = (option, search) =>
  [option.sku, optionId(option), option.option].some(value => value && String(value).toLowerCase().includes(search));

// Start from a single priced option, never a price from the parent or a
// comparison from a sibling. An explicit SKU search takes precedence.
export function initialOption(variants, query) {
  const term = query.trim().toLowerCase();
  let hit = term ? variants.findIndex(v => String(v.sku ?? "").toLowerCase() === term ||
    optionId(v).toLowerCase() === term) : -1;
  if (term && hit < 0) hit = variants.findIndex(v => matchesOption(v, term));
  let lowest, from, to;
  variants.forEach(({price}, index) => {
    const value = paise(price);
    if (value == null) return;
    if (from == null || value < from) {
      from = value;
      lowest = index;
    }
    if (to == null || value > to) to = value;
  });
  return { index: hit >= 0 ? hit : lowest ?? 0,
    range: from !== to ? "From " + currency.format(from / 100) + " to " + currency.format(to / 100) : null };
}

const bases = { compare_at: "Brand compare-at", regular: "Brand regular price", mrp: "Verified MRP" };
const statuses = {
  missing: "Missing", expired: "Expired", conflict: "Conflicting evidence",
  "check failed": "Check failed", review: "Needs review", exempt: "Documented exemption",
};

export function previewPrice(v) {
  const quote = paise(v.price);
  const verified = v.verificationStatus === "verified" && paise(v.mrp) != null;
  const basis = Object.hasOwn(bases, v.comparisonBasis) ? v.comparisonBasis : null;
  const reference = paise(v.comparisonPrice);
  const official = basis === "mrp";
  const valid = reference && basis && (!official || (verified && paise(v.mrp) === reference));
  // A reference may explain a difference but never establishes the MRP.
  const difference = valid && quote && reference > quote && Number.isSafeInteger((reference - quote) * 100)
    ? Math.floor(((reference - quote) * 100) / reference) : null;
  return {
    source: amount(v.source), quote: amount(v.price),
    mrp: verified ? amount(v.mrp) : Object.hasOwn(statuses, v.verificationStatus)
      ? statuses[v.verificationStatus] : "Unverified",
    verified,
    basis: valid ? bases[basis] : paise(v.compareAt) ? bases.compare_at : null,
    comparison: valid ? amount(v.comparisonPrice) : paise(v.compareAt) ? amount(v.compareAt) : null,
    percent: difference > 0 && difference === v.discount ? difference : null,
  };
}
