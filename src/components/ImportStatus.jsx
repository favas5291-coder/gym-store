import { useEffect, useRef, useState } from "react";
import { connectionView, measured, savedConnectionCheck } from "../utils/importVerification";
import { count, stamp } from "../utils/salesReadiness";
import PrivateCatalogue from "./PrivateCatalogue";

const result = n => measured(n) ? count(n) : "Not checked";
const actions = {
  "catalogue-connection": "Review connection",
  "import-history": "Review scan details",
  prices: "Add official prices",
};

function Problem({ issue, stage, go }) {
  return <>
    <strong>{issue[0]}</strong>{stage && " · " + stage}
    <p>{issue[1]}</p>
    <button type="button" onClick={() => go(issue[2])}>{actions[issue[2]]}</button>
  </>;
}

export default function ImportStatus({ detail, view, busy, go, verify, retry, review, plan, token, request }) {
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
  const [file, showFile] = useState(false);
  const [tested, showCheck] = useState(null);
  const check = tested || savedConnectionCheck(source, task);
  const [cooling, cool] = useState(false);
  const [testing, setTesting] = useState(false);
  const controller = useRef(null);
  // Test results belong to a single saved revision. A new run owns its own stage.
  useEffect(() => {
    showCheck(null);
    setTesting(false);
    return () => controller.current?.abort();
  }, [source.id, source.revision, task?._id, task?.active, pending, token]);
  useEffect(() => {
    const unlock = Math.max(Date.parse(check?.retryAt) || 0, (Date.parse(check?.checkedAt) || 0) + 10000);
    const delay = unlock - Date.now();
    cool(delay > 0);
    if (delay > 0) {
      const timer = setTimeout(() => cool(false), Math.min(delay, 2147483647));
      return () => clearTimeout(timer);
    }
  }, [check?.retryAt, check?.checkedAt]);
  const connection = connectionView(source, check);
  const lastGood = check?.lastGoodAt || source.lastReadableAt;
  const canTest = !busy && !source.paused && !testing && !cooling && !pending && !task?.active && measured(source.revision);
  async function test() {
    if (!canTest) return;
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    setTesting(true);
    showCheck(null);
    try {
      const data = await request(token, "/repair/test-connection", "POST",
        { source: source.id, revision: source.revision }, c.signal);
      if (!c.signal.aborted) showCheck(data?.success && data.connection ? data.connection : {});
    } catch {
      if (!c.signal.aborted) showCheck({});
    } finally {
      if (!c.signal.aborted) setTesting(false);
    }
  }
  return (
    <section id="verification" className="pub-scan pub-verify" aria-label="Catalogue verification">
      <div className="pub-ready-head">
        <div>
          <h3>Catalogue verification</h3>
          <small>{connection.origin || "Check website address"} · {connection.type} {connection.valid ? "validated" : "configured"}</small>
        </div>
        <button type="button" className="pub-secondary" disabled={!canTest} onClick={test}>
          {testing ? "Testing…" : "Test connection"}
        </button>
      </div>
      <div aria-live="polite">
        {source.paused ? <p>Connection paused. Resume in Advanced Settings to run a check.</p>
          : pending ? <p>{stage || "Checking the catalogue"} · Pending checks will continue on the server.</p>
          : testing ? <p>Checking access and catalogue format…</p>
          : check ? <section className="pub-needed" data-valid={connection.valid} aria-label="Connection test result">
            {connection.valid ? <>
              <strong>Catalogue readable</strong>
              {connection.fields.length > 0 && <p>Parsed fields · {connection.fields.join(" · ")}</p>}
              <p>Choose Import all products to check this catalogue and prepare private drafts.</p>
              {problem?.[2] === "prices" && <Problem issue={problem} stage={stage} go={go} />}
            </> : <Problem issue={connection.problem} stage={connection.stage} go={go} />}
            {check.checkedAt && <small>Tested · {stamp(check.checkedAt)}</small>}
            {check.retryAt && cooling && <small>Retry after {stamp(check.retryAt)}</small>}
          </section>
          : problem ? <div className="pub-needed">
            <Problem issue={problem} stage={stage} go={go} />
            {task?.active && task.due && <small>Next retry · {stamp(task.due)}</small>}
          </div> : !view.checked && !task?.active && <p>We’ll check catalogue access before verifying prices.</p>}
      </div>
      {lastGood && lastGood !== check?.checkedAt && <small>Last successful connection · {stamp(lastGood)}</small>}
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
        {!file && <button type="button" disabled={busy || testing || !canVerify} onClick={() => verify()}>Import all products</button>}
        {connection.origin && <button type="button" className="pub-secondary" aria-expanded={file}
          onClick={() => showFile(!file)}>Use catalogue file</button>}
        {canRetry && <button type="button" className="pub-secondary" disabled={busy || testing} onClick={retry}>
          Retry failed items ({count(retryable)})
        </button>}
      </div>
      {!file && <small>{source.mrpAutomation?.expired ? "You can import facts now. Renew the official MRP source under Advanced Settings before verifying prices." :
        join && !pending ? "Queue price verification after the current import. No second import will start." :
          "Connection and price checks prepare a private preview. Publication and live price changes are separate."}</small>}
      {canRetry && <small>Retries use saved approvals for existing live listings.</small>}
      {file && connection.origin && <PrivateCatalogue key={connection.origin} initialOrigin={connection.origin}
        {...{ token, request, busy }} />}
    </section>
  );
}
