import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

function save(text, filename, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime + ";charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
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
    request(token, "/supplier-request/" + encodeURIComponent(sourceId) + "/missing-evidence",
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
