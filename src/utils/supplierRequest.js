import Papa from "papaparse";

const optionKey = (row, v) => (v.key === "v_undefined" ? row.key : v.key);
export function supplierCsv(rows) {
  const header = [
    "Product ID",
    "Variant ID",
    "SKU",
    "Product",
    "Colour",
    "Size",
    "Product URL",
    "General product photo",
    "Colour photo",
    "MRP",
  ];
  // Keep IDs as text and guard against spreadsheet formula injection.
  return (
    "\ufeff" +
    Papa.unparse(
      [
        header,
        ...rows.flatMap((r) =>
          r.variants.map((v) =>
            [
              r.key,
              v.key === "v_undefined" ? "" : v.key,
              v.sku,
              r.name,
              v.color,
              v.size,
              r.url,
              r.image,
              v.image || "",
              "",
            ].map((x) => (/^[\s]*[=+@-]/.test(x) ? "'" + x : x)),
          ),
        ),
      ],
      { quotes: true },
    )
  );
}

export function saveSupplierCsv(rows) {
  const url = URL.createObjectURL(
    new Blob([supplierCsv(rows)], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.download = "GymDrobe-missing-MRPs.csv";
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function options(rows) {
  return rows.flatMap((row) =>
    row.variants.map((v) => ({
      key: optionKey(row, v),
      id: row.key,
      sku: v.sku || "",
      name: row.name,
      option: v.option || "",
      mrp: v.mrp,
      exempt: row.mrpExempt,
    })),
  );
}

export const asMap = (text) =>
  new Map(
    (text || "")
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split(",")),
  );
export const prices = (map) =>
  [...map].map(([key, value]) => [key, value].join(",")).join("\n");

// Keep a newly issued link in memory only until it is answered, revoked,
// replaced or expires. Refreshing an unrelated brand must never recover it.
export function refreshedRequest(previous, next) {
  if (
    !next ||
    next.changed ||
    next.submittedAt ||
    next.requestId !== previous?.requestId
  )
    return next;
  return { ...next, token: previous?.token };
}
export function requestStatus(entry, review) {
  if (!entry) return "none";
  if (!entry.submittedAt) return "waiting";
  if (review && !review.lines.length && (review.previewed || review.covered))
    return "previewed";
  return "received";
}
function uniqueOptions(rows) {
  const result = new Map();
  for (const v of options(rows))
    result.set(v.key, result.has(v.key) ? null : v);
  return result;
}

// A response may arrive days after creation. Refuse reassigned keys, ambiguous
// variants and values already covered by the current supplier agreement.
export function reviewPrices(reply, rows, draft) {
  const requested = uniqueOptions(reply.rows),
    current = uniqueOptions(rows);
  const merged = asMap(draft);
  const lines = [],
    conflicts = [];
  let skipped = 0,
    previewed = 0,
    covered = 0;
  for (const [key, value] of asMap(reply.answers)) {
    const item = requested.get(key),
      live = current.get(key);
    if (
      !live ||
      !item ||
      live.id !== item.id ||
      live.sku !== item.sku ||
      live.name !== item.name ||
      live.option !== item.option ||
      live.exempt
    ) {
      skipped++;
      continue;
    }
    // Keep all previously verified and pending values intact. A newly supplied
    // variant MRP must not replace a product-level approval or another draft.
    const prior = [live.mrp, merged.get(key), merged.get(live.id)].find(
      (amount) =>
        amount != null &&
        Number(amount) > 0 &&
        Number(amount) !== Number(value),
    );
    if (prior != null) {
      conflicts.push({ ...live, prior, value });
      skipped++;
    } else if (merged.has(key) || merged.has(live.id)) previewed++;
    else if (live.mrp > 0) covered++;
    else {
      merged.set(key, value);
      lines.push({ ...live, value });
    }
  }
  return {
    text: prices(merged),
    lines,
    skipped,
    previewed,
    covered,
    conflicts,
  };
}
