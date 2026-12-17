import Papa from "papaparse";
import { unzipSync, strFromU8 } from "fflate";
const header = ["Product ID", "Variant ID", "SKU", "Product", "Option", "MRP"];
const code = (v) =>
  String(v ?? "")
    .trim()
    .replace(/^'/, "");
const safe = (v) =>
  v == null ? "" : (/^[\s]*[=+@-]/.test(String(v)) ? "'" : "") + String(v);
export function template(rows) {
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
              v.option,
              "",
            ].map(safe),
          ),
        ),
      ],
      { quotes: true },
    )
  );
}
// Read values only. No hyperlinks, formulas, macros, embedded objects or remote resources.
export function excelRows(bytes) {
  let size = 0,
    n = 0;
  const files = unzipSync(bytes, {
    filter(f) {
      if (++n > 1500) throw Error("Too many files in this workbook.");
      if (!/^xl\/(sharedStrings|worksheets\/sheet1)\.xml$/.test(f.name))
        return false;
      if ((size += f.originalSize) > 12000000)
        throw Error("Split the price list into smaller files.");
      return true;
    },
  });
  function xml(name) {
    const buf = files["xl/" + name + ".xml"];
    if (!buf) return null;
    const raw = strFromU8(buf);
    if (/<!DOCTYPE|<!ENTITY/i.test(raw))
      throw Error("Use a plain supplier workbook.");
    const doc = new DOMParser().parseFromString(raw, "application/xml");
    if (doc.querySelector("parsererror, f"))
      throw Error("Upload plain cell values without formulas.");
    return doc;
  }
  const strings = Array.from(
    xml("sharedStrings")?.querySelectorAll("si") || [],
    (s) => s.textContent,
  );
  const sheet = xml("worksheets/sheet1");
  if (!sheet) throw Error("Put the supplier list on Sheet 1.");
  return Array.from(sheet.querySelectorAll("row"), (row) => {
    const cells = [];
    for (const cell of row.querySelectorAll("c")) {
      const col = cell.getAttribute("r")?.match(/^[A-Z]{1,2}(?=\d)/)?.[0];
      if (!col) continue;
      const index =
        [...col].reduce((s, c) => s * 26 + c.charCodeAt(0) - 64, 0) - 1;
      const value = cell.querySelector("v, is")?.textContent || "";
      cells[index] =
        cell.getAttribute("t") === "s" ? strings[Number(value)] : value;
    }
    return cells;
  });
}
export async function readSheet(file, rows) {
  if (file.size > 5000000) throw Error("Choose a CSV or XLSX file under 5 MB.");
  let data;
  if (/\.xlsx$/i.test(file.name))
    data = excelRows(new Uint8Array(await file.arrayBuffer()));
  else if (/\.csv$/i.test(file.name)) {
    const parsed = Papa.parse(await file.text(), { skipEmptyLines: "greedy" });
    if (parsed.errors.length) throw Error("Check the CSV columns and quotes.");
    data = parsed.data;
  } else throw Error("Save the price list as CSV or Excel (.xlsx).");
  return matchRows(data, rows);
}
function canonical(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    for (const key of [...url.searchParams.keys()])
      if (/^(utm_.*|gclid|fbclid|msclkid|_pos|_sid|_ss)$/i.test(key))
        url.searchParams.delete(key);
    url.searchParams.sort();
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    url.hash = "";
    return url.href;
  } catch {
    return "";
  }
}
function sharedRows(data, rows) {
  const header = ["Product ID", "URL", "Currency", "MRP for all variants (INR)"];
  if (data[0].length !== 4 || header.some((s,i) => data[0][i] !== s))
    throw Error("Keep the four columns of the shared MRP template unchanged.");
  const products = new Map(), unique = new Set(), duplicates = new Set();
  for (const row of rows) {
    products.set(row.key, products.has(row.key) ? null : row);
    for (const v of row.variants) {
      if (unique.has(v.key)) duplicates.add(v.key);
      unique.add(v.key);
    }
  }
  const out = new Map();
  data.slice(1).forEach((cells,i) => {
    const [id, url, currency, value] = cells.map(v => String(v ?? "").trim());
    if (!value) return;
    const row = products.get(id);
    const price = value.replace(/^₹\s*/, "");
    if (!row || !/^p_[A-Za-z0-9_:/-]{1,180}$/.test(id) ||
        cells.length !== 4 || currency !== "INR" || !canonical(url) ||
        canonical(url) !== canonical(row.url) || !/^\d{1,8}(\.\d{1,2})?$/.test(price) ||
        Number(price) <= 0 || row.variants.length < 2 || row.pendingSource ||
        row.variants.some(v => !/^v_[A-Za-z0-9_:/-]{1,180}$/.test(v.key) ||
          v.key === "v_undefined" || duplicates.has(v.key) || out.has(v.key) ||
          v.mrp != null || v.verificationStatus !== "missing"))
      throw Error("Row " + (i+2) + " · Check the product, URL and currency. Use the variant template for changed or partly verified products.");
    for (const v of row.variants) out.set(v.key,price);
  });
  if (!out.size) throw Error("No filled MRP cells were found.");
  return [...out].map(pair => pair.join(",")).join("\n");
}

export function matchRows(data, rows) {
  const names = (data[0] || []).map((x) =>
    code(x)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, ""),
  );
  // For one-off declarations bind the ceiling to the exact current
  // variant IDs. Future variants need new evidence or a scoped live feed.
  if (names.includes("mrpforallvariantsinr")) return sharedRows(data, rows);
  const col = (...keys) => names.findIndex((k) => keys.includes(k));
  const barcodeCols = names.flatMap((name, i) => ["barcode", "gtin", "ean"].includes(name) ? [i] : []);
  const amount = col("mrp", "mrpinr", "maximumretailprice", "verifiedmrp"),
    url = col("url", "producturl", "canonicalurl"),
    currency = col("currency"),
    pid = col("productid", "productkey"),
    vid = col("variantid"),
    sku = col("sku", "variantsku", "productsku");
  if (amount < 0 || (!barcodeCols.length && Math.max(pid, vid, sku, url) < 0))
    throw Error(
      "Include MRP and a product ID, variant ID, SKU, barcode or product URL column.",
    );
  const byId = new Map(),
    bySku = new Map(),
    byBarcode = new Map(),
    byUrl = new Map(),
    out = new Map();
  function add(map, key, target) {
    if (!key) return;
    map.set(key, map.has(key) ? null : target);
  }
  for (const r of rows) {
    const product = { p: r.key, id: r.key, url: canonical(r.url) };
    add(byId, r.key, product);
    add(byUrl, product.url, product);
    for (const v of r.variants) {
      const target = {
        p: r.key,
        barcode: code(v.barcode),
        url: product.url,
        id: v.key === "v_undefined" ? r.key : v.key,
        sku: code(v.sku).toUpperCase(),
      };
      if (v.key !== "v_undefined") add(byId, v.key, target);
      if (target.id !== r.key || r.variants.length === 1) {
        add(bySku, target.sku, target);
        add(byBarcode, target.barcode, target);
      }
    }
  }
  data.slice(1).forEach((row, i) => {
    const raw = code(row[amount]);
    if (!raw) return;
    const codes = barcodeCols.map(j => code(row[j])).filter(Boolean);
    const p = code(row[pid]).replace(/^p_/, ""),
      v = code(row[vid]).replace(/^v_/, ""),
      b = codes[0],
      u = code(row[url]),
      s = code(row[sku]).toUpperCase();
    const target = v
      ? byId.get("v_" + v)
      : s
        ? bySku.get(s)
        : b
          ? byBarcode.get(b)
          : p
            ? byId.get("p_" + p)
            : byUrl.get(canonical(u));
    const error = (msg) => {
      throw Error("Row " + (i + 2) + " · " + msg);
    };
    if (
      !target ||
      !/^([pv]_[A-Za-z0-9_:/-]{1,180})$/.test(target.id) ||
      (u && (!target.url || canonical(u) !== target.url)) ||
      codes.some(value => target.barcode !== value) ||
      (code(row[currency]) && code(row[currency]) !== "INR") ||
      (p && target.p !== "p_" + p) ||
      (s && target.sku !== s)
    )
      error("Unmatched or ambiguous item. Use the template IDs.");
    const value = raw.replace(/^₹\s*/, "");
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(value) || Number(value) <= 0)
      error("Enter a positive MRP in rupees.");
    if (out.has(target.id) && out.get(target.id) !== value)
      error("Conflicting MRPs for one item.");
    out.set(target.id, value);
  });
  if (!out.size) throw Error("No filled MRP cells were found.");
  return [...out].map((pair) => pair.join(",")).join("\n");
}

// The request is an allowlisted export under the saved policy. Never use
// preview prices or draft edits to infer which variants are in that file.
export function evidenceRows(csv, count) {
  if (typeof csv !== "string" || csv.length > 5000000 || !Number.isSafeInteger(count) ||
      count < 1 || count > 50000) return null;
  const { data, errors } = Papa.parse(csv, { delimiter: ",", skipEmptyLines: true });
  const [header, ...lines] = data;
  const barcodeColumn = header?.[8] === "Barcode";
  const expected = ["Brand", "Product ID", "Variant ID", "SKU", "Product",
    "Colour", "Size", "URL", ...(barcodeColumn ? ["Barcode"] : []), "Currency", "MRP"];
  if (errors.length || lines.length !== count || header?.length !== expected.length ||
      expected.some((name, i) => header[i] !== name))
    return null;
  const result = [];
  for (const row of lines) {
    const [, productId, variantId, sku, name, colour, size] = row;
    const barcode = barcodeColumn ? row[8] : "";
    if (row.length !== expected.length || row.at(-2) !== "INR" || row.at(-1) !== "" ||
        !productId || (barcode && !/^(?:\d{8}|\d{12,14})$/.test(barcode))) return null;
    result.push({ productId, variantId, sku, name, colour, size, barcode,
      search: [name, colour, sku, productId, variantId, barcode].join(" ").toLowerCase() });
  }
  return result;
}

export function filterEvidence(rows, query, size) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter(row => (!size || row.size === size) &&
    terms.every(term => row.search.includes(term)));
}
