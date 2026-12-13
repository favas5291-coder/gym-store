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

// A response may arrive days after creation. Refuse reassigned keys, ambiguous
// variants and values already covered by the current supplier agreement.
export function reviewPrices(reply, rows, draft) {
  const requested = new Map(options(reply.rows).map((v) => [v.key, v]));
  const current = new Map();
  for (const v of options(rows))
    current.set(v.key, current.has(v.key) ? null : v);
  const merged = asMap(draft);
  const lines = [];
  let skipped = 0, previewed = 0, covered = 0;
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
    if (merged.has(key) || merged.has(live.id)) {
      if (Number(merged.get(key) ?? merged.get(live.id)) === Number(value))
        previewed++;
      else skipped++;
      continue;
    }
    if (live.mrp > 0) {
      if (Number(live.mrp) === Number(value)) covered++;
      else skipped++;
      continue;
    }
    merged.set(key, value);
    lines.push({ ...live, value });
  }
  return { text: prices(merged), lines, skipped, previewed, covered };
}
