import { measured } from "../utils/importVerification";
import { count, stamp } from "../utils/salesReadiness";

const result = n => measured(n) ? count(n) : "Not checked";
const actions = {
  "catalogue-connection": "Review connection",
  "import-history": "Review scan details",
  prices: "Add official prices",
};

export default function ImportStatus({ detail, view, busy, go, verify, retry, review, plan }) {
  const { source, jobs, verification } = detail;
  const { pending, stage, problem, canVerify, canRetry, retryable, join } = view;
  const saved = verification?.lastGood;
  const task = jobs[0];
  const measuredRun = task && (task.discovered > 0 || task.methodA > 0 || task.methodB > 0);
  const canReview = !!plan?.rows?.length && !pending && !task?.active;
  const metrics = [
    ["Bulk import", measuredRun ? task.methodA : null],
    ["Product pages", measuredRun ? task.methodB : null],
    ["MRP verified", canReview ? plan.mrp?.verified : null, "Fully verified"],
    ["Ready for approval", canReview ? plan.candidates : null, "Ready"],
  ];
  return (
    <section id="verification" className="pub-scan pub-verify" aria-label="Catalogue verification">
      <div className="pub-ready-head">
        <h3>Catalogue verification</h3>
        <small>{source.origin} · {source.platform || "Platform not confirmed"}</small>
      </div>
      {source.paused ? <p>Connection paused. Resume in Advanced Settings to run a check.</p>
        : pending ? <p role="status">{stage || "Checking the catalogue"} · Pending checks will continue on the server.</p>
        : problem ? <div className="pub-needed">
          <strong>{problem[0]}</strong>{stage && " · " + stage}
          <p>{problem[1]}</p>
          <button type="button" onClick={() => go(problem[2])}>{actions[problem[2]]}</button>
        </div> : !source.platform && !task?.active && <p>Detect the catalogue before checking supplier prices.</p>}
      {saved?.at && <p>Last valid check · {stamp(saved.at)}<br />
        Products {result(saved.products)} · Options {result(saved.variants)}<br />
        Fully verified products {result(saved.verified)} · Missing MRP {result(saved.missing)}
      </p>}
      <div className="pub-methods">
        {metrics.map(([title, n, filter]) => <button key={title} type="button"
          disabled={!measured(n)} onClick={() => filter ? review(filter) : go("run-" + task._id)}>
          {title}<strong>{result(n)}</strong>
        </button>)}
      </div>
      <small>Products by method in the latest run can overlap. Verification and approval counts use the current preview.</small>
      <div className="pi-actions">
        <button type="button" disabled={busy || !canVerify} onClick={() => verify()}>Connect, import and verify</button>
        <button type="button" className="pub-secondary" disabled={busy || !canRetry} onClick={retry}>
          Retry failed items{!pending && !task?.active && measured(retryable) && " (" + count(retryable) + ")"}
        </button>
      </div>
      <small>{source.mrpAutomation?.expired ? "Renew the MRP source approval under Advanced Settings." :
        join && !pending ? "Queue price verification after the current import. No second import will start." :
          "Connection and price checks prepare a private preview. Publication and live price changes are separate."}</small>
      {canRetry && <small>Retries use saved approvals for existing live listings.</small>}
    </section>
  );
}
