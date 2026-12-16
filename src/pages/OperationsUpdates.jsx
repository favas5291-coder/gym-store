import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Gauge, Inbox } from "lucide-react";

const destinations = new Set([
  "/admin/operations", "/admin", "/admin/manual-fulfilment", "/admin/automatic-brand-importer",
]);
const delivery = {
  inbox: "Inbox", queued: "Email queued", sent: "Email sent",
  unconfirmed: "Email unconfirmed", failed: "Email failed",
};
const severity = {
  urgent: ["Urgent", "Failed"], review: ["Review", "Waiting"],
  info: ["Update", "Off"], recovered: ["Recovered", "Active"],
};

function ReportState({ error, label }) {
  return error
    ? <p role="alert">Couldn’t load {label}. Retrying automatically.</p>
    : <p role="status">Checking {label}…</p>;
}

function EmailChoice({ settings, busy, update }) {
  const saved = settings.emailEnabled ? (settings.urgentOnly ? "urgent" : "all") : "off";
  const [choice, choose] = useState(saved);
  if (!settings.emailAvailable) return (
    <p>Inbox only. Email requires a configured sender and the verified operations mailbox owner.</p>
  );
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      update("settings", { emailEnabled: choice !== "off", urgentOnly: choice !== "all" });
    }}>
      <label>
        Founder email updates
        <select value={choice} disabled={busy} onChange={(e) => choose(e.target.value)}>
          <option value="off">Inbox only</option>
          <option value="urgent">Email urgent alerts</option>
          <option value="all">Email updates and reports</option>
        </select>
      </label>
      <p>Applies to the verified operations mailbox. Existing critical alerts are managed separately.</p>
      <button type="submit" disabled={busy || choice === saved}>Save email preference</button>
    </form>
  );
}

function Message({ item, busy, update, time }) {
  const [label, state] = severity[item.severity] || severity.info;
  const brand = /^\/admin\/automatic-brand-importer\?source=[a-f0-9]{24}$/.test(item.path);
  return (
    <li className="ops-message" data-unread={!item.read}>
      <div className="ops-flex">
        <span className="ops-tag" data-state={state}>{label}</span>
        <small>{!item.read && "Unread · "}{time(item.at)}</small>
      </div>
      <h3>{item.title}</h3>
      <p>{item.body}</p>
      <div className="ops-flex">
        <small>{delivery[item.delivery] || "Delivery unknown"}</small>
        {(destinations.has(item.path) || brand) && <Link to={item.path}>
          Open {brand ? "brand" : item.path === "/admin/operations" ? "operations" : "details"} →
        </Link>}
        {!item.read && (
          <button className="ops-outline" type="button" disabled={busy}
            onClick={() => update("read", { id: item.id })}>Mark as read</button>
        )}
      </div>
    </li>
  );
}

export function FounderInbox({ report, time, update, outcome, navigate, hasNewer }) {
  const { data, error } = report;
  const valid = Array.isArray(data?.messages) && data.settings;
  const { busy } = outcome;
  return (
    <section id="ops-founder" className="ops-card" aria-labelledby="ops-inbox-title">
      <div className="ops-flex">
        <h2 id="ops-inbox-title"><Inbox size={20} aria-hidden="true" /> Founder inbox</h2>
        {valid && <span className="ops-tag" data-state={data.unread ? "Waiting" : "Off"}>{data.unread} unread</span>}
      </div>
      {outcome.message && <p role="status">{outcome.message}</p>}
      {outcome.error && <p role="alert">{outcome.error}</p>}
      {valid ? (
        <>
          <p>{hasNewer ? "Earlier messages" : data.messages[0]?.title || "No messages yet."}</p>
          <small>Last successful check · {time(data.health?.lastSuccess)}</small>
          {data.health?.lastError && <p>Last error · {time(data.health.lastError)}</p>}
        </>
      ) : <ReportState error={error || Boolean(data)} label="messages" />}
      <p><Link to="/notifications">Manage admin alerts and browser notifications</Link></p>
      <details className="ops-update-panel">
        <summary>Messages and email settings <ChevronDown aria-hidden="true" size={18} /></summary>
        {valid && (
          <>
            <p>Reports at 8 am, 2 pm and 9 pm IST. Weekly and monthly summaries appear here too.</p>
            {data.unread > 0 && <button className="ops-outline" type="button" disabled={busy}
              onClick={() => update("read", { all: true })}>Mark all as read</button>}
            <ul className="ops-incidents">
              {data.messages.map((item) => <Message key={item.id} item={item} time={time} busy={busy} update={update} />)}
            </ul>
            <div className="ops-flex">
              {hasNewer && <button className="ops-outline" type="button"
                disabled={busy} onClick={() => navigate()}>Newer messages</button>}
              {data.nextBefore && <button className="ops-outline" type="button"
                disabled={busy} onClick={() => navigate(data.nextBefore)}>Older messages</button>}
            </div>
            <div className="ops-setup">
              <EmailChoice key={String(data.settings.emailEnabled) + data.settings.urgentOnly}
                settings={data.settings} busy={busy} update={update} />
            </div>
          </>
        )}
      </details>
    </section>
  );
}

const statusLabels = {
  healthy: ["Healthy", "Active"], degraded: ["Needs review", "Waiting"],
  stale: ["Checks overdue", "Failed"], starting: ["Starting", "Off"],
  pending: ["Pending", "Off"], failed: ["Failed", "Failed"], slow: ["Slow", "Waiting"],
  missed: ["Overdue", "Failed"], ok: ["Passed", "Active"],
};
const metrics = {
  LCP: "Main content", INP: "Interaction delay", CLS: "Layout shift", TTFB: "First byte",
  Batch: "Next batch of cards", RoutePaint: "Link to route paint", Image: "First image request",
};
function Status({ status }) {
  const [label, state] = statusLabels[status] || ["Unknown", "Off"];
  return <span className="ops-tag" data-state={state}>{label}</span>;
}
function measurement(value, unit = " ms") {
  return Number.isFinite(value) ? value.toLocaleString("en-IN", { maximumFractionDigits: 4 }) + unit : "—";
}
function Samples({ title, rows }) {
  return (
    <>
      <h3>{title}</h3>
      {rows.length ? (
        <dl className="ops-values">
          {rows.map(({ metric, device, name, p50, p75, p95, samples, target }) => {
            const unit = metric === "CLS" ? "" : " ms";
            const warning = Number.isFinite(p75) && Number.isFinite(target) && p75 > target;
            return (
              <div key={name || device + metric}>
                <dt>{name || (device + " · " + (metrics[metric] || metric))}
                  <small>{Number.isFinite(target) && <>{metric && metric + " · "}Target {measurement(target, unit)} · </>}
                    {samples} {samples === 1 ? "sample" : "samples"}</small>
                  {Number.isFinite(p50) && Number.isFinite(p95) &&
                    <small>Median {measurement(p50)} · p95 {measurement(p95)}</small>}
                </dt>
                <dd>{warning && <span className="ops-tag">Over target</span>} {measurement(p75, unit)}</dd>
              </div>
            );
          })}
        </dl>
      ) : <p>No samples recorded.</p>}
    </>
  );
}

const capacityStatus = {
  normal: "Normal capacity", protecting: "Giving checkout priority", recovering: "Restoring import capacity",
};
const pressure = {
  checkout: "checkout in progress", latency: "slow checkout", errors: "checkout errors",
  database: "database demand", memory: "high memory use",
};

function CheckoutCapacity({ value }) {
  if (!value || !Object.hasOwn(capacityStatus, value.state)) return null;
  return <>
    <h3>Import capacity · This server</h3>
    <p>{capacityStatus[value.state]}{pressure[value.reason] ? " · " + pressure[value.reason] : ""}</p>
    <dl className="ops-values">
      <div><dt>Checkout and payment requests in progress</dt><dd>{value.quotesInFlight}</dd></div>
      <div><dt>Active catalogue readers</dt><dd>{value.activeReaders}</dd></div>
      <div><dt>Extra readers allowed</dt><dd>{value.optionalLimit}</dd></div>
      <div><dt>Optional checks deferred since restart</dt><dd>{value.deferred}</dd></div>
    </dl>
  </>;
}

export function PerformanceReport({ report, time }) {
  const { data, error } = report;
  const valid = [data?.checks, data?.field, data?.apis].every(Array.isArray);
  const problems = valid && data.checks.filter((row) => ["failed", "slow", "missed"].includes(row.status));
  const trends = data?.fieldTrends?.filter(row => row.over) || [];
  return (
    <section id="ops-speed" className="ops-card" aria-labelledby="ops-speed-title">
      <div className="ops-flex">
        <h2 id="ops-speed-title"><Gauge size={20} aria-hidden="true" /> Site speed</h2>
        {valid && <Status status={data.status} />}
      </div>
      {valid ? (
        <>
          <p>{problems.length ? "Review " + problems.map((row) => row.label).join(", ")
            : "Automated checks and response times"}</p>
          <small>Latest check · {time(data.lastCheckAt)}</small>
          {trends.length > 0 && <p>Speed team review · {trends.map(row => row.device + " " + row.metric).join(", ")} exceeded target in two consecutive 15-minute periods.</p>}
        </>
      ) : <ReportState error={error || Boolean(data)} label="speed checks" />}
      <details className="ops-update-panel">
        <summary>Speed and availability <ChevronDown aria-hidden="true" size={18} /></summary>
        {valid && (
          <>
            <CheckoutCapacity value={data.checkoutPriority} />
            <h3>Automated checks</h3>
            <p>Latest result and share of successful checks over the past 24 hours.</p>
            {data.checks.length ? (
              <dl className="ops-values">
                {data.checks.map((row) => (
                  <div key={row.name}>
                    <dt>{row.label}<small>{time(row.checkedAt)} · Every {row.intervalMinutes} min</small></dt>
                    <dd><Status status={row.status} /> {measurement(row.ms)}
                      <small>{Number.isFinite(row.uptimePct) ? measurement(row.uptimePct, "%") + " passed" : "No success rate yet"}</small>
                      {row.attempts > 0 && <small>{row.attempts} checks · {row.timeouts} timeouts</small>}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : <p>No checks recorded.</p>}
            <h3>75th percentile · Past 24 hours</h3>
            <p>Three in four samples were at or below each result. Device samples come from customers who opted in.</p>
            <Samples title="Customer devices" rows={data.field} />
            {data.field.some(row => !Number.isFinite(row.target)) &&
              <p>Batch timing runs from requesting more cards to their first paint. Route timing ends when the new page shell paints. Image timing measures the first observed image transfer.</p>}
            <Samples title="API responses" rows={data.apis} />
            {!!data.errors?.length && <><h3>API failures</h3>
              {data.errors.map(row => <p key={row.name}>{row.name} · {row.client} client errors · {row.server} server errors · {row.timeout} timeouts · {row.closed} disconnects</p>)}</>}
            {(!!data.diagnostics?.length || !!data.releases?.length) && <details className="ops-update-panel">
              <summary>Server timings and releases <ChevronDown aria-hidden="true" size={18} /></summary>
              <p>Startup measures process start to listening. Starting covers the first 30 seconds of process life. Warm covers later requests. Scanning means a catalogue reader was running when the quote arrived.</p>
              <Samples title="Server timings" rows={data.diagnostics || []} />
              {data.releases?.map(row => <Samples key={row.release} title={"API release " + row.release} rows={row.apis} />)}
            </details>}
          </>
        )}
      </details>
    </section>
  );
}
