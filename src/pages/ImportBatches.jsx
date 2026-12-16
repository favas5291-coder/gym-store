import { useState } from "react";
import { count, stamp } from "../utils/salesReadiness";

function Difference({ data }) {
  if (!data) return <p>No comparable catalogue check yet.</p>;
  return (
    <div>
      <strong>Latest catalogue check · {data.complete ? "Complete" : "Partial"}</strong>
      <p>{count(data.added)} added · {count(data.changed)} changed · {count(data.unchanged)} unchanged · {count(data.held)} held</p>
      <small>{data.absent == null ? "Absences have not been checked against a complete catalogue."
        : count(data.absent) + " missing from this check. Missing listings stay saved."}</small>
      {data.scopeIssue && <p className="pub-needed">{data.scopeIssue}</p>}
    </div>
  );
}

export default function ImportBatches({ source, token, request, run, busy, refresh }) {
  const [history, setHistory] = useState(null);
  const [plan, setPlan] = useState(null);
  const [confirmed, confirm] = useState(false);
  const [receipt, setReceipt] = useState("");
  const [error, setError] = useState("");
  const path = "/" + source.id + "/import-batches";
  async function load() {
    setPlan(null);
    setHistory(await request(token, path));
  }
  const perform = (task) => run(async () => {
    setError("");
    confirm(false);
    try {
      await task();
    } catch (e) {
      // The response might have been lost after the server committed the undo.
      // Never replay it or allow an old preview to remain actionable.
      setPlan(null);
      setError(e.message || "Check the batch history before continuing.");
    }
  });
  function inspect(batch) {
    perform(async () => {
      setReceipt("");
      setPlan(null);
      const { preview } = await request(token, path + "/" + batch.id);
      setPlan({ ...preview, id:batch.id });
    });
  }
  function undo() {
    if (!source.paused || busy || !confirmed || !plan?.canUndo || !plan.token) return;
    perform(async () => {
      const result = await request(token, path + "/" + plan.id + "/undo", "POST", {token:plan.token});
      if (!result.success) throw Error("Recheck the batch before continuing.");
      setReceipt("Batch reversed. Fields restored " + count(result.restored) +
        " · unchanged protected fields " + count(result.protected) + " · listings held " + count(result.held));
      await Promise.all([load(), refresh()]);
    });
  }
  return (
    <details className="pi-batches" onToggle={e => {
      if (e.currentTarget.open && !busy) perform(load);
      else { setPlan(null); confirm(false); }
    }}>
      <summary>Catalogue changes and batch recovery</summary>
      <button className="pub-secondary" type="button" disabled={busy} onClick={() => perform(load)}>Refresh batches</button>
      {error && <p role="alert">{error}</p>}
      {receipt && <p role="status">{receipt}</p>}
      {history && <>
        <Difference data={history.difference} />
        <p>Recent batches with saved changes</p>
        {!history.batches.length && <small>No batches recorded yet.</small>}
        {history.batches.map(batch => (
          <article key={batch.id}>
            <div className="pub-ready-head">
              <div>
                <strong>{stamp(batch.at)} · {batch.mode}</strong>
                <small>Batch {batch.id.slice(-8)} · {count(batch.added)} added · {count(batch.changed)} changed · {count(batch.held)} held</small>
              </div>
              {batch.undone ? <strong>Reversed</strong> :
                <button type="button" className="pub-secondary" disabled={busy}
                  aria-expanded={plan?.id === batch.id} onClick={() => inspect(batch)}>Preview reversal</button>}
            </div>
            {plan?.id === batch.id && <div className="pub-review">
              <p>Only unchanged imported fields can be restored. New listings and price changes may be placed on hold. Orders, reservations and payments stay intact.</p>
              {plan.rows.map((row,i) => (
                <div key={i}>
                  <strong>{row.name}</strong>
                  {row.restore.length > 0 && <small>Restore · {row.restore.join(", ")}</small>}
                  {row.protected.length > 0 && <small>Keep · {row.protected.join(", ")}</small>}
                  {row.hold && <strong>Hold this listing for review</strong>}
                </div>
              ))}
              {!source.paused || !plan.canUndo || !plan.token
                ? <p>{plan.reason || "Pause this connection and review the batch again."}</p>
                : <>
                  <label className="pub-check">
                    <input type="checkbox" checked={confirmed} onChange={e => confirm(e.target.checked)} disabled={busy} />
                    I reviewed the changes and holds for this batch.
                  </label>
                  <button type="button" disabled={!confirmed || busy} onClick={undo}>Reverse this batch</button>
                </>}
              <button type="button" className="pub-secondary" disabled={busy}
                onClick={() => { setPlan(null); confirm(false); }}>Cancel</button>
            </div>}
          </article>
        ))}
      </>}
    </details>
  );
}
