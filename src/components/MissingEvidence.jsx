import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

function save(text, filename, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime + ";charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Load the spreadsheet reader only on demand. Search stays in memory
// and operates on the same snapshot as the download button.
function EvidenceFinder({ packet }) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(null);
  const [query, setQuery] = useState("");
  const [size, setSize] = useState("");
  const [start, setStart] = useState(0);
  const limit = 5;
  useEffect(() => {
    if (!open || index) return;
    let cancelled = false;
    import("../utils/supplierSheet").then(({ evidenceRows, filterEvidence }) => {
      if (cancelled) return;
      const rows = evidenceRows(packet.csv, packet.count);
      if (!rows) throw Error();
      const sizes = [...new Set(rows.map(row => row.size).filter(Boolean))];
      setIndex({ rows, sizes, filterEvidence, hasBarcodes: rows.some(row => row.barcode) });
    }).catch(() => { if (!cancelled) setIndex({ error: true }); });
    return () => { cancelled = true; };
  }, [open, index, packet]);
  const results = useMemo(() => index?.rows ? index.filterEvidence(index.rows, query, size) : [],
    [index, query, size]);
  const end = Math.min(results.length, start + limit);
  return <details className="pub-find" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Find a variant in this request</summary>
    {open && (index?.error ? <p role="alert">Preview unavailable. Download the CSV to review the request.</p> :
      !index ? <p role="status">Reading the request…</p> : <>
        <p>This request uses the saved MRP settings. Draft edits stay separate. Filters only change this view.</p>
        <div className="pub-find-fields">
          <label>{index.hasBarcodes ? "Product, colour, SKU, ID or barcode" : "Product, colour, SKU or ID"}
            <input type="search" value={query} autoComplete="off" maxLength={120}
              onChange={event => { setQuery(event.target.value); setStart(0); }} />
          </label>
          {index.sizes.length > 0 && <label>Exact size
            <select value={size} onChange={event => { setSize(event.target.value); setStart(0); }}>
              <option value="">All sizes</option>
              {index.sizes.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>}
        </div>
        <p role="status">{results.length
          ? (results.length === 1 ? "1 matching option" : (start + 1) + "–" + end + " of " + results.length + " matching options")
          : "No matching options in this file. Check the filters or review any exclusions below."}</p>
        <ul>{results.slice(start, end).map((row, i) =>
          <li key={start + i}>
            <strong>{row.name || row.productId}</strong>
            <div>{[row.colour, row.size].filter(Boolean).join(" · ")}</div>
            <small>{row.sku ? "SKU " + row.sku + " · " : ""}{row.variantId || row.productId}</small>
            {row.barcode && <div><small>Barcode {row.barcode}</small></div>}
          </li>)}
        </ul>
        {results.length > limit && <div className="pub-find-nav">
          <button type="button" disabled={!start} onClick={() => setStart(start - limit)}>Previous options</button>
          <button type="button" disabled={end >= results.length} onClick={() => setStart(end)}>Next options</button>
        </div>}
      </>)}
  </details>;
}

// This is a read-only export. Preparing a document never creates a supplier
// link, sends a message or accepts prices on the merchant's behalf.
export default function MissingEvidence({ sourceId, token, request, deepLink, openPrices }) {
  const [open, setOpen] = useState(deepLink);
  const [packet, setPacket] = useState(null);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const panel = useRef(null);
  useEffect(() => {
    if (deepLink) {
      setOpen(true);
      panel.current?.scrollIntoView({block: "center"});
    }
  }, [deepLink]);

  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    setPacket(null);
    setError("");
    request(token, "/supplier-request/" + encodeURIComponent(sourceId) + "/missing-evidence?barcodes=1",
      "GET", null, abort.signal).then(data => {
      if (abort.signal.aborted) return;
      if (data?.success !== true || !Number.isSafeInteger(data.count) || data.count < 0 ||
        !Array.isArray(data.warnings) || (data.count && (!data.csv || !data.draft || !/\.csv$/i.test(data.filename)))) {
        throw Error("The missing price list could not be verified.");
      }
      setPacket(data);
    }).catch(e => { if (!abort.signal.aborted) setError(e.message); });
    return () => abort.abort();
  }, [open, sourceId, token, request, attempt]);

  return <div className="pub-evidence" ref={panel}>
    <button type="button" className="pub-primary" aria-expanded={open} aria-controls="evidence-files"
      onClick={() => setOpen(!open)}>{open ? "Close MRP request" : "Review missing MRPs for this brand"}</button>
    {open && <div id="evidence-files">
      <strong>Pricing lead · Official MRP evidence</strong>
      <p>Request India MRPs for the listed variants. Nothing is sent automatically.</p>
      {error ? <div role="alert">{error} <button type="button" onClick={() => retry(n => n + 1)}>Try again</button></div>
        : !packet ? <p role="status">Preparing the current variant list…</p> : <>
          {packet.count > 0 ? <>
            <p><b>{packet.count}</b> {packet.count === 1 ? "variant" : "variants"} across <b>{packet.products}</b> {packet.products === 1 ? "product" : "products"}</p>
            {packet.groupRequest?.count > 0 && packet.groupRequest.csv && <div className="pub-shared-request">
              <strong>One MRP for every size and colour?</strong>
              <p>Ask the manufacturer to fill one row per product only when the same India MRP applies to <b>every</b> variant. Leave other rows blank and use the variant file for exceptions.</p>
              <button type="button" onClick={() => save(packet.groupRequest.csv,
                packet.filename.replace(/\.csv$/i, "-shared.csv"), "text/csv")}>
                Download shared MRP form ({packet.groupRequest.count} {packet.groupRequest.count === 1 ? "product" : "products"})
              </button>
              <small>Upload a confirmed file to preview current variants. Connect a recurring list only if the declaration also covers future variants through the approval expiry.</small>
            </div>}
            <EvidenceFinder packet={packet} />
            <button type="button" onClick={() => save(packet.csv, packet.filename, "text/csv")}>Download missing MRPs (CSV)</button>
            <details>
              <summary>Review supplier draft</summary>
              <pre>{packet.draft}</pre>
              <button type="button" onClick={() => save(packet.draft, packet.filename.replace(/\.csv$/i, ".txt"), "text/plain")}>Download supplier draft (TXT)</button>
            </details>
          </> : <p role="status">No missing variants can be exported right now.</p>}
          {packet.excluded > 0 && <p>{packet.excluded} {packet.excluded === 1 ? "variant" : "variants"} excluded from the file.</p>}
          {packet.warnings.map((warning, i) => <p className="pub-problems" key={i}>{warning}</p>)}
        </>}
      <button type="button" onClick={openPrices}>Upload or connect official prices</button>
    </div>}
    <Link to={"/admin/operations?brand=" + encodeURIComponent(sourceId)}>Pricing lead · View operations</Link>
  </div>;
}
