import { count, stamp } from "../utils/salesReadiness";
import { scanView } from "../utils/scanProgress";

const notes = {
  queued: "Waiting for a worker to start this check.",
  retrying: "A check failed. The worker will retry from its saved position.",
  interrupted: "Progress has stopped. Check the worker and its last saved position in Operations.",
  failed: "Check the connection and the latest error under Advanced Settings.",
  partial: "Only part of this check finished. Review the results under Advanced Settings.",
  unchanged: "The supplier reported no changes. No products were scanned again.",
  idle: "No scan has been recorded for this connection.",
  paused: "Resume the connection under Advanced Settings to restart checks.",
};

export default function CatalogueScan({ scan, pages, stage }) {
  const view = scanView(scan, pages);
  const { complete, percent, elapsed, eta, speed } = view;
  const note = notes[scan.state] || (scan.active && stage);
  const showCounts = !["idle", "unchanged"].includes(scan.state);
  const active = scan.active && scan.state === "running";
  const successful = scan.state === "unchanged" || complete;
  return (
    <section className="pub-scan" aria-labelledby="scan-title">
      <div className="pub-ready-head">
        <h3 id="scan-title">{view.title}</h3>
        <strong role="status" className="pub-scan-state"
          data-tone={successful ? "success" : active || scan.state === "idle" ? "normal" : "warning"}>
          {view.status}{percent !== null && " · " + percent + "%"}
        </strong>
      </div>
      {percent !== null && (
        <progress aria-label={pages ? "Catalogue pages checked" : "Products inspected"}
          max={view.expected} value={view.checked} />
      )}
      {note && <p>{note}</p>}
      {showCounts && <dl className="pub-scan-values">
        <div><dt>{pages ? "Pages checked" : "Products inspected"}</dt>
          <dd>{count(view.checked)}{view.expected !== null && " / " + count(view.expected)}</dd></div>
        <div><dt>Variants inspected</dt><dd>{count(scan.inspectedVariants)}</dd></div>
        <div><dt>Errors & skips</dt><dd>{count(scan.errors)}</dd></div>
        <div><dt>Elapsed time</dt><dd>{elapsed || "Unknown"}</dd></div>
      </dl>}
      {(speed || eta) && <p>
        {speed}{speed && eta && " · "}{eta && "About " + eta + " left on this scan"}
      </p>}
      {scan.mode === "prepare" && <small>This checks a private draft. Live listings stay unchanged.</small>}
      {showCounts && !scan.active && !["activate", "prepare"].includes(scan.mode) &&
        Number.isSafeInteger(scan.activatedProducts) && (
          <p>Newly shoppable · {count(scan.activatedProducts)} products · {count(scan.activatedVariants)} variants</p>
        )}
      {scan.finishedAt && scan.finishedAt !== scan.lastSuccess && <small>Finished · {stamp(scan.finishedAt)}</small>}
      {scan.lastSuccess && <small>Last successful stock sync · {stamp(scan.lastSuccess)}</small>}
      {scan.nextRun && <small>{scan.active ? "Next attempt" : "Next scheduled sync"} · {stamp(scan.nextRun)}</small>}
    </section>
  );
}
