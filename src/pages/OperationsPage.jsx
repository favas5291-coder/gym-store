import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Activity, ArrowUpRight, ChevronDown, CirclePause, Download, FileChartColumn, ListChecks, Plus, RefreshCw, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  costs,
  expenseReceipt,
  fetchReport,
  formatPaise,
  roleStatus,
  limits,
  purchaseStatus,
  purchasingPolicy,
} from "../utils/operations.js";
import { FounderInbox, PerformanceReport } from "./OperationsUpdates.jsx";
import "./OperationsPage.css";

const base =
  (import.meta.env.VITE_API_URL || "http://localhost:5000/api").trim().replace(/\/+$/, "") + "/admin/";
const number = (n) => (Number.isSafeInteger(n) ? n.toLocaleString("en-IN") : "—");
const time = (value) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }) + " IST"
    : "No check recorded";
const orderLink = (id) => "/admin/manual-fulfilment?orderId=" + encodeURIComponent(id);

async function request(token, path, signal, method = "GET", body) {
  const response = await fetch(base + path, {
    signal,
    method,
    cache: "no-store",
    redirect: "error",
    headers: { Authorization: "Bearer " + token, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) throw Error(data?.message || "The server did not confirm the request.");
  return data;
}

// Independent requests keep the stop control usable even during a ledger outage.
function useReport(path, revision = 0, polling = true) {
  const { token } = useAuth();
  const [state, setState] = useState({});
  useEffect(() => {
    if (!token || !path) return;
    let pending, timer;
    async function load() {
      clearTimeout(timer);
      pending?.abort();
      pending = null;
      if (polling && document.hidden) return;
      const controller = new AbortController();
      pending = controller;
      const timeout = setTimeout(() => controller.abort(), 25000);
      try {
        const data = await request(token, path, controller.signal);
        if (controller === pending) setState({ data, path, revision, token });
      } catch {
        if (controller === pending) setState({ error: true, path, revision, token });
      } finally {
        clearTimeout(timeout);
        if (polling && controller === pending) timer = setTimeout(load, 60000);
      }
    }
    timer = setTimeout(load, 0);
    if (polling) document.addEventListener("visibilitychange", load);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", load);
      pending?.abort();
      pending = null;
    };
  }, [token, path, revision, polling]);
  return state.token === token && state.path === path && state.revision === revision ? state : {};
}

// A lease can expire before the next report arrives. Follow the server's
// clock using elapsed time and refresh badges without another API call.
function useSignalTime(data) {
  const [clock, setClock] = useState(null);
  useEffect(() => {
    if (!data) return;
    const initial = Date.parse(data.asOf);
    if (!Number.isFinite(initial)) return;
    const received = performance.now();
    const deadlines = [data.roles, data.dispatch?.heads].filter(Array.isArray)
      .flatMap(list => list.map(row => Date.parse(row?.validUntil)));
    deadlines.push(Date.parse(data.dispatch?.asOf) + 360000);
    let timer;
    function schedule(now) {
      const next = Math.min(...deadlines.filter(t => t > now));
      if (Number.isFinite(next)) timer = setTimeout(() => {
        const current = initial + performance.now() - received;
        setClock({ initial, now: current });
        schedule(current);
      }, next - now + 1);
    }
    schedule(initial);
    return () => clearTimeout(timer);
  }, [data]);
  const initial = Date.parse(data?.asOf);
  return clock?.initial === initial ? clock.now : initial;
}

function ReadState({ error, name }) {
  return error ? (
    <p role="alert">Couldn’t load {name}. Retrying automatically.</p>
  ) : (
    <p role="status">Checking {name}…</p>
  );
}
function Numbers({ items, currency = false }) {
  return (
    <dl className="ops-values">
      {items.map(([label, amount]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{currency ? formatPaise(amount) : number(amount)}</dd>
        </div>
      ))}
    </dl>
  );
}

const metrics = (counts) => [
  ["Orders received", counts.orders],
  ["Paid in full", counts.paid],
  ["Purchased", counts.purchased],
  ["Purchased automatically", counts.automaticPurchase],
  ["Awaiting supplier confirmation", counts.awaitingConfirmation],
  ["Purchased manually", counts.manualPurchase],
  ["Negative contribution or forecast", counts.negativeContribution],
  ["Payment mismatches", counts.paymentMismatch],
  ["Open refunds", counts.refundOpen],
  ["In transit", counts.shipped],
  ["Delivered", counts.delivered],
  ["Cancelled", counts.cancelled],
  ["Returns", counts.returns],
  ["Needs review", counts.attention],
  ["Unconfirmed costs", counts.unresolvedCosts],
];
const amounts = (finance) => [
  ["Sales excluding cancellations", finance.sales],
  ["Payments before refunds", finance.received],
  ["Supplier purchases", finance.purchases],
  ["Unpurchased items · estimated", finance.estimatedOutstandingCosts],
  ["Shipping expenses", finance.shipping],
  ["Other expenses", finance.expenses],
  ["Refunds", finance.refunds],
  ["COD advances", finance.codAdvances],
  ["COD outstanding", finance.codDue],
  ["Supplier reimbursements", finance.reimbursed],
  ["Gross markup", finance.grossMarkup],
  ["Estimated contribution", finance.estimatedContribution],
  ["Realized contribution", finance.realizedContribution],
];

function ExpenseForm({ entry, saved }) {
  const { token } = useAuth();
  const [busy, save] = useState(false);
  const [message, warn] = useState("");
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const controller = new AbortController();
    let timeout;
    try {
      const receipt = expenseReceipt(Object.fromEntries(new FormData(event.currentTarget)), entry);
      const total =
        receipt.gatewayPaise + receipt.taxPaise + receipt.returnShippingPaise + receipt.otherPaise;
      if (
        !window.confirm(
          "Record " +
            formatPaise(total) +
            " in expenses and " +
            formatPaise(receipt.reimbursementPaise) +
            " reimbursed for " +
            (entry.orderNumber || entry.orderId) +
            "? This replaces previous expenses across the entire order. No funds move.",
        )
      )
        return;
      warn("");
      save(true);
      timeout = setTimeout(() => controller.abort(), 25000);
      await request(
        token,
        "operations/ledger/" + entry.orderId + "/expenses",
        controller.signal,
        "POST",
        receipt,
      );
      saved(entry.orderNumber || entry.orderId);
    } catch (err) {
      warn(
        err.name === "TypeError" || err.name === "AbortError"
          ? "Receipt unconfirmed. Refresh before retrying."
          : err.message,
      );
    } finally {
      clearTimeout(timeout);
      save(false);
    }
  }
  const confirmed = entry.confirmedExpenses;
  return (
    <details>
      <summary>{confirmed ? "Review confirmed costs" : "Confirm order costs"}</summary>
      {confirmed && (
        <>
          <p>
            Last receipt · {confirmed.reference} · {time(confirmed.at)}
          </p>
          <Numbers currency items={costs.map(([key, label]) => [label, confirmed[key]])} />
        </>
      )}
      <p>
        Enter verified totals in rupees for this whole order. Exclude the supplier purchase and initial
        shipping. Enter zero only for confirmed zero amounts.
      </p>
      <form onSubmit={submit}>
        <div className="ops-fields">
          <label>
            Receipt reference
            <input required name="reference" minLength={6} maxLength={100} autoComplete="off" />
          </label>
          {costs.map(([key, label]) => (
            <label key={key}>
              {label} (₹)
              <input required name={key} type="text" inputMode="decimal" maxLength={12} autoComplete="off" />
            </label>
          ))}
        </div>
        {message && <p role="alert">{message}</p>}
        <button type="submit" disabled={busy}>
          Review receipt
        </button>
      </form>
    </details>
  );
}

function Changes({ orderId }) {
  const { data, error } = useReport("operations/ledger/" + orderId + "/history");
  if (!data) return <ReadState error={error} name="order history" />;
  if (!data.revisions.length) return <p>No recorded history yet.</p>;
  return data.revisions.map(({ _id, observedAt, entry }) => (
    <p key={_id}>
      {time(observedAt)} · {entry.status} · Received {formatPaise(entry.received)} · Purchases{" "}
      {formatPaise(entry.purchases)} · Refunds {formatPaise(entry.refunds)}
    </p>
  ));
}

function History({ orderId }) {
  const [expanded, show] = useState(false);
  return (
    <details onToggle={(e) => show(e.currentTarget.open)}>
      <summary>Recent order history</summary>
      {expanded && <Changes orderId={orderId} />}
    </details>
  );
}

function Journal({ period, revision }) {
  const [lastReceipt, report] = useState("");
  const [refresh, reload] = useState(0);
  const ledger = useReport("operations/ledger?period=" + period + "&limit=25", revision + ":" + refresh);
  if (!ledger.data) return <ReadState name="ledger" error={ledger.error} />;
  if (!ledger.data.entries.length) return <p>No ledger entries for this period.</p>;
  return (
    <>
      {lastReceipt && (
        <p role="status">Costs recorded for {lastReceipt}. The overview refreshes every minute.</p>
      )}
      {ledger.data.entries.map((entry) => (
        <details className="ops-entry" key={entry.orderId}>
          <summary>
            {entry.orderNumber || entry.orderId} · {entry.status} · {formatPaise(entry.sales)}
          </summary>
          <p>{time(entry.createdAt)}</p>
          <Numbers
            currency
            items={[
              ["Received", entry.received],
              ["Purchases", entry.purchases],
              ["Refunds", entry.refunds],
              ["Estimated contribution", entry.estimatedContribution],
              ["Realized contribution", entry.realizedContribution],
            ]}
          />
          {entry.reasons?.map((reason, i) => (
            <p key={i}>{reason}</p>
          ))}
          <Link to={orderLink(entry.orderNumber || entry.orderId)}>Review fulfilment →</Link>
          <History orderId={entry.orderId} />
          {entry.canConfirmExpenses && (
            <ExpenseForm
              key={entry.evidenceVersion}
              entry={entry}
              saved={(reference) => {
                report(reference);
                reload((v) => v + 1);
              }}
            />
          )}
        </details>
      ))}
    </>
  );
}

function Downloads({ period }) {
  const { token } = useAuth();
  const pending = useRef(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, [token, period]);

  async function download(format) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const timeout = setTimeout(() => controller.abort(), 30000);
    setError(false);
    setBusy(format);
    try {
      const file = await fetchReport(base, token, period, format, controller.signal);
      if (pending.current !== controller) return;
      const link = document.createElement("a");
      const url = URL.createObjectURL(file);
      link.href = url;
      link.download = "GymDrobe-" + period + "." + format;
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      link.click();
    } catch {
      if (pending.current === controller) setError(true);
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) {
        pending.current = null;
        setBusy("");
      }
    }
  }

  return (
    <div>
      <div className="ops-controls" role="group" aria-label={period === "briefing" ? "Download briefing" : "Download report"}>
        {["xlsx", "pdf"].map((format) => (
          <button key={format} className="ops-outline" disabled={!!busy} type="button" onClick={() => download(format)}>
            <Download size={16} aria-hidden="true" />
            {busy === format ? "Preparing…" : format === "xlsx" ? "Excel" : "PDF"}
          </button>
        ))}
      </div>
      {error && <p role="alert">Download failed. Try the report again.</p>}
    </div>
  );
}

function Insights({ report, briefing }) {
  const { priorities, topBrand, topProduct, lossBrand, lossProduct, lossSupplier } = report;
  if (!Array.isArray(priorities) && !topBrand && !topProduct && !lossBrand && !lossProduct && !lossSupplier) return null;
  return (
    <div className="ops-insights ops-pair">
      <div>
        <h3>Best sellers · units on fully paid orders</h3>
        {[[topBrand, "Brand"], [topProduct, "Product"]].map(([entry, label]) => (
          <p key={label}>{label} · <strong>{entry ? entry.name + " · " + number(entry.units) : "Unconfirmed"}</strong></p>
        ))}
        {(lossBrand || lossProduct || lossSupplier) && (
          <>
            <h3>Most confirmed losses</h3>
            {lossSupplier && <p>{lossSupplier.name} · {number(lossSupplier.orders)} single-supplier orders</p>}
            {lossBrand && <p>{lossBrand.name} · {number(lossBrand.orders)} single-brand orders</p>}
            {lossProduct && <p>{lossProduct.name} · {number(lossProduct.orders)} single-product orders</p>}
          </>
        )}
      </div>
      <div>
        <h3>{briefing ? "Tomorrow’s priorities" : "Priorities"}</h3>
        {priorities?.length ? (
          <ul>{priorities.map((item) => <li key={item}>{item}</li>)}</ul>
        ) : <p>No priorities recorded for this report.</p>}
      </div>
    </div>
  );
}

function DailyReports({ revision }) {
  const { data, error } = useReport("operations/daily", revision);
  if (!data) return <ReadState name="daily reports" error={error} />;
  const briefing = data.latestBriefing;
  return (
    <>
      {briefing ? <DailyReport report={briefing} briefing /> : <p>No 9 pm briefing recorded yet.</p>}
      <h3>Full days</h3>
      {data.reports?.length
        ? data.reports.map((report) => <DailyReport key={report.day} report={report} />)
        : <p>No completed daily reports recorded yet.</p>}
    </>
  );
}

function DailyReport({ report, briefing = false }) {
  return (
    <details className="ops-entry">
      <summary>
        {briefing && "9 pm IST briefing · "}{report.day} · {number(report.counts.orders)} orders
      </summary>
      <div className="ops-flex">
        <p>{briefing && "Orders through " + time(report.until) + " · "}Recorded {time(report.recordedAt)}</p>
        {briefing && <Downloads period="briefing" />}
      </div>
      <Insights report={report} briefing={briefing} />
      <div className="ops-pair">
        <Numbers
          items={[
            ...metrics(report.counts),
            ["Products imported", report.counts.imported],
            ["Published", report.counts.published],
            ["Stock changes", report.counts.stock],
            ["Restocked", report.counts.restocked],
            ["Sold out", report.counts.soldOut],
            ["Prices updated", report.counts.prices],
            ["Repaired", report.counts.repaired],
            ["Supervisor checks", report.counts.checks],
            ["Checks with issues", report.counts.flaggedChecks],
            ["Department cases opened", report.counts.caseOpened],
            ["Verified fixes", report.counts.caseVerified],
            ["Cases reopened", report.counts.caseReopened],
            ["Cases escalated", report.counts.caseEscalated],
            ["Issue groups cleared", report.counts.clearedGroups],
            ["Sync schedules restored", report.counts.schedulesRestored],
            ["Buying restored", report.counts.purchaseRecovered],
            ["Buying paused", report.counts.purchasePaused],
            ["Restricted at last check", report.counts.recovery?.restricted],
            ["With reported stock", report.counts.recovery?.withStock],
            ["Restricted and sold out", report.counts.recovery?.soldOut],
            ["Stock unclear", report.counts.recovery?.unknown],
            ["Missing MRP evidence", report.counts.recovery?.missingMRP],
            ["Catalogue responses sampled", report.counts.requests],
            ["Average response (ms)", report.counts.meanResponseMs],
            ["Responses taking ≥1s", report.counts.slowResponses],
            ["Server errors", report.counts.serverErrors],
          ]}
        />
        <Numbers items={[
          ...amounts(report.finance),
          ["Payment gateway fees", report.finance.gateway],
          ["Taxes", report.finance.taxes],
          ["Return shipping", report.finance.returnShipping],
        ]} currency />
      </div>
      <p>Gateway fees, taxes and return shipping are included in other expenses. Unpurchased item estimates exclude shipping and fees.</p>
    </details>
  );
}

function Comparison({ report }) {
  const previous = report.comparison;
  if (!previous) return null;
  const rows = [
    ["counts", number, [["Orders", "orders"], ["Paid in full", "paid"], ["Delivered", "delivered"], ["Returns", "returns"]]],
    ["finance", formatPaise, [
      ["Sales", "sales"], ["Payments received", "received"], ["Supplier purchases", "purchases"],
      ["Refunds", "refunds"], ["Realized contribution", "realizedContribution"],
    ]],
  ];
  return (
    <details>
      <summary>Compare with the previous period</summary>
      <p>Previous · {time(previous.since)} to {time(previous.until)}</p>
      <table className="ops-comparison">
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">Selected</th>
            <th scope="col">Previous</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([group, format, fields]) => fields.map(([label, key]) => (
            <tr key={key}>
              <th scope="row">{label}</th>
              <td>{format(report[group][key])}</td>
              <td>{format(previous[group]?.[key])}</td>
            </tr>
          )))}
        </tbody>
      </table>
    </details>
  );
}

function Business({ data, period, revision }) {
  const [showLedger, openLedger] = useState(false);
  const [showReports, openReports] = useState(false);
  const { counts, finance } = data;
  return (
    <section className="ops-card" id="ops-business">
      <div className="ops-flex">
        <h2>Business overview</h2>
        <Downloads key={period} period={period} />
      </div>
      <p>Orders placed since {time(data.since)}. Contribution stays unconfirmed until the costs are known.</p>
      <Insights report={data} />
      <Comparison report={data} />
      <details onToggle={(e) => openReports(e.currentTarget.open)}>
        <summary>Daily reports</summary>
        {showReports && <DailyReports revision={revision} />}
      </details>
      {counts.reconciledOrders > 0 && counts.reconciledOrders < counts.orders && (
        <p>
          Realized contribution on {number(counts.reconciledOrders)} of {number(counts.orders)} orders ·{" "}
          <strong>{formatPaise(finance.reconciledContribution)}</strong>
        </p>
      )}
      <div className="ops-pair">
        <div>
          <h3>Orders</h3>
          <Numbers items={metrics(counts)} />
          <Link to="/admin/orders">Manage orders →</Link>
        </div>
        <div>
          <h3>Finance</h3>
          <Numbers currency items={amounts(finance)} />
        </div>
      </div>
      <details>
        <summary>Payments and confirmed expenses</summary>
        <Numbers
          currency
          items={[
            ["Payment gateway fees", finance.gateway],
            ["Taxes", finance.taxes],
            ["Return shipping", finance.returnShipping],
            ["Retained after refunds", finance.retained],
            ["Balances due", finance.balancesDue],
            ["Supplier settlements paid", finance.settlementPaid],
            ["Supplier settlements pending", finance.settlementPending],
            ["Outstanding supplier obligations", finance.settlementOutstanding],
          ]}
        />
        <p>
          Fees, taxes and return shipping are included in other expenses. Values remain unconfirmed until
          every order in the period has the necessary records. Unpurchased item estimates exclude shipping and fees.
        </p>
      </details>
      <details onToggle={(e) => openLedger(e.currentTarget.open)}>
        <summary>Order ledger · latest 25</summary>
        {showLedger && <Journal period={period} revision={revision} />}
      </details>
    </section>
  );
}

const tools = {
  research: "/admin/automatic-brand-importer",
  listing: "/admin/automatic-brand-importer",
  pricing: "/admin/brands/pricing",
  inventory: "/admin/brands/inventory",
  delivery: "/admin/orders",
  support: "/admin/support",
  purchasing: "/admin/manual-fulfilment",
  finance: "/admin/orders",
  payments: "/admin#payment-health",
  returns: "/admin/returns",
};

const caseStatuses = {
  assigned: "Assigned",
  working: "In progress",
  evidence: "Awaiting evidence",
  review: "Needs review",
  verifying: "Verifying",
  resolved: "Resolved",
};

function CaseAction({ item }) {
  if (item.state === "resolved") return null;
  const evidence = item.state === "evidence" && item.id?.startsWith("mrp:") && item.connection;
  const importer = item.tool === "importer" || (item.tool === "listing" && item.connection) || evidence;
  const source = item.connection ? "?source=" + encodeURIComponent(item.connection) : "";
  if (item.tool === "speed") return <a href="#ops-speed">Review speed checks ↑</a>;
  if (item.tool === "founder") return <a href="#ops-founder">Review messages ↑</a>;
  const path = importer
    ? tools.research + source + (evidence ? "&missingEvidence=1" : "")
    : tools[item.tool];
  if (typeof path === "string") {
    return (
      <Link to={path}>
        {evidence ? "Review missing MRPs" : importer ? "Open importer" : "Open tools"}
        <ArrowUpRight size={16} aria-hidden="true" />
      </Link>
    );
  }
  const quality = item.tool === "quality" || item.department === "Checkout" || item.department === "Quality assurance";
  return <a href={quality ? "#ops-quality" : "#ops-supervisor"}>Review checks ↓</a>;
}

function TeamDetails({ item }) {
  return (
    <div className="ops-assignment">
      <p><strong>Lead</strong> · {item.lead || "Unassigned"}</p>
      <p><strong>Backup</strong> · {item.backup || "Unassigned"}</p>
      <p><strong>Assigned specialists</strong> · {item.specialists?.join(", ") || "No assignments recorded"}</p>
    </div>
  );
}

function AssignedCase({ item, asOf }) {
  const resolved = item.state === "resolved";
  const overdue = !resolved && Date.parse(item.dueAt) <= Date.parse(asOf);
  const waiting = item.state === "evidence" && item.id?.startsWith("mrp:");
  return (
    <details className="ops-assigned">
      <summary>
        <span>
          <strong>{item.brand ? item.brand + " · " : ""}{item.department}</strong>
          <span className="ops-reason">{waiting ? "Waiting for official MRP evidence" : item.reason}</span>
          <small>
            {item.owner || "Unassigned"} · {resolved
              ? "Verified " + time(item.verifiedAt)
              : item.dueAt ? (overdue ? "Overdue since " : "Due ") + time(item.dueAt) : "No deadline recorded"}
          </small>
        </span>
        <span className="ops-tag" data-state={resolved ? "Active" : overdue || item.escalated ? "Failed" : ""}>
          {item.escalated && !resolved ? "Escalated" : caseStatuses[item.state] || "Unknown"}
        </span>
        <ChevronDown size={17} aria-hidden="true" />
      </summary>
      {!resolved && (
        <div className="ops-next ops-flex">
          <p><strong>Next</strong> · {item.action || "No action recorded"}</p>
          <CaseAction item={item} />
        </div>
      )}
      <TeamDetails item={item} />
      {item.escalated && !resolved && <p>Current stage · {caseStatuses[item.state] || "Unknown"}</p>}
      <p>Impact · {number(item.impact)} &nbsp; Attempts · {number(item.attempts)} &nbsp; Checks · {number(item.checks)} &nbsp; Reopened · {number(item.reopens)}</p>
      <p>Opened {time(item.openedAt)} · Last seen {time(item.lastSeen)}</p>
      {item.observedAt && <p>Last observation · {time(item.observedAt)}</p>}
      {item.lastAttempt && <p>Last recovery check · {time(item.lastAttempt)}</p>}
      {!resolved && item.nextTry && <p>Next checkout retry eligible · {time(item.nextTry)}</p>}
    </details>
  );
}

function DepartmentHead({ head, stale, signalTime }) {
  const status = stale ? "Last known" : roleStatus(head, signalTime);
  return (
    <details className="ops-assigned">
      <summary>
        <span>
          <strong>{head.department}</strong>
          <span className="ops-reason">{head.lead}</span>
          <small>Open · {number(head.open)} &nbsp; Overdue · {number(head.overdue)} &nbsp; Verified in 24h · {number(head.verified24h)}</small>
        </span>
        <span className="ops-tag" data-state={status}>{status}</span>
        <ChevronDown size={17} aria-hidden="true" />
      </summary>
      <div className="ops-next">
        {head.priority && <p><strong>{head.priority.owner}</strong> · {[head.priority.brand, head.priority.reason].filter(Boolean).join(" · ")}</p>}
        <p><strong>Next</strong> · {head.action || "No action recorded"}</p>
      </div>
      {head.detail && <p>{head.detail}</p>}
      {Number.isSafeInteger(head.attempts) && <dl className="ops-case-counts" aria-label="Team activity">
        <div><dt>Opened in 24h</dt><dd>{number(head.opened24h)}</dd></div>
        <div><dt>Reopened in 24h</dt><dd>{number(head.reopened24h)}</dd></div>
        <div><dt>Verified in 24h</dt><dd>{number(head.verified24h)}</dd></div>
        <div><dt>Attempts on open cases</dt><dd>{number(head.attempts)}</dd></div>
      </dl>}
      {head.timedCases > 0 && Number.isFinite(head.meanResolutionMs) &&
        <p>Mean time to resolution · {(head.meanResolutionMs / 60000).toFixed(1)} min for {number(head.timedCases)} closed in the past 24h and still resolved.</p>}
      <TeamDetails item={head} />
      {head.cadence && <p>Schedule · {head.cadence}</p>}
      <p>Last signal · {time(head.heartbeat)}<br />Last activity · {time(head.lastWork)}</p>
    </details>
  );
}

function DepartmentCases({ dispatch, asOf, signalTime }) {
  const [view, setView] = useState("Open");
  const [department, selectDepartment] = useState("");
  const [limit, setLimit] = useState(5);
  if (!Array.isArray(dispatch?.heads) || !Array.isArray(dispatch?.cases)) {
    return (
      <section className="ops-card" id="ops-departments">
        <h2>Department cases</h2>
        <p>Case assignments unavailable. <a href="#ops-health">Check worker signals ↓</a></p>
      </section>
    );
  }
  const age = signalTime - Date.parse(dispatch.asOf);
  // A snapshot older than two three-minute supervisor checks may be misleading.
  const stale = dispatch.stale || !Number.isFinite(age) || age >= 6 * 60000;
  const selected = (item) => !department || item.department === department;
  const heads = dispatch.heads.filter(selected);
  const cases = dispatch.cases.filter((item) =>
    selected(item) && (view === "Resolved") === (item.state === "resolved"));
  const items = view === "Teams" ? heads : cases;
  return (
    <section id="ops-departments" className="ops-card" aria-labelledby="ops-case-title">
      <div className="ops-flex">
        <h2 id="ops-case-title">Department cases</h2>
        <small>Last review · {time(dispatch.asOf)}</small>
      </div>
      {stale && <p role="alert">Updates overdue. These are the last recorded assignments.</p>}
      <dl className="ops-case-counts" aria-label="All departments">
        {[
          ["Open", dispatch.open], ["Overdue", dispatch.overdue],
          ["Verified in 24h", dispatch.verified24h], ["Reopened in 24h", dispatch.reopened24h],
        ].map(([label, count]) => (
          <div key={label}><dt>{label}</dt><dd>{number(count)}</dd></div>
        ))}
      </dl>
      <div className="ops-flex ops-filters">
        <div className="ops-controls">
          <div role="group" aria-label="Show department cases">
            {["Open", "Resolved", "Teams"].map((option) => (
              <button key={option} type="button" aria-pressed={option === view}
                onClick={() => { setView(option); setLimit(5); }}>
                {option}
              </button>
            ))}
          </div>
        </div>
        <select aria-label="Filter by department" value={department}
          onChange={(event) => { selectDepartment(event.target.value); setLimit(5); }}>
          <option value="">All departments</option>
          {dispatch.heads.map((head) => <option key={head.id}>{head.department}</option>)}
        </select>
      </div>
      {view === "Teams" && <p>Specialists are listed by assignment. <a href="#ops-health">Check worker signals ↓</a></p>}
      {!items.length && <p>No {view === "Teams" ? "teams" : view.toLowerCase() + " cases"} in this report.</p>}
      {items.slice(0, limit).map((item) => view === "Teams"
        ? <DepartmentHead head={item} stale={stale} signalTime={signalTime} key={item.id} />
        : <AssignedCase item={item} asOf={asOf} key={item.id} />)}
      {limit < items.length && (
        <button className="ops-outline" type="button" onClick={() => setLimit((n) => n + 10)}>
          Show more · {number(items.length - limit)} remaining
        </button>
      )}
    </section>
  );
}

function CatalogueReview() {
  // Suggestions are calculated on demand and discarded when the panel closes.
  const { data, error } = useReport("catalogue-review", 0, false);
  if (error) return <p role="alert">Couldn’t check the catalogue. Close and reopen this section to retry.</p>;
  if (!data) return <p role="status">Reviewing the catalogue…</p>;
  return (
    <>
      <p>
        {number(data.scanned)} items checked · {number(data.examples)} examples
      </p>
      {!data.issues.length ? (
        <p>No suggestions in this review.</p>
      ) : (
        <>
          <p>
            Up to 40 recent issues. Verify suggestions against the brand’s original listing. No changes have
            been applied.
          </p>
          <ul className="ops-suggestions">
            {data.issues.map((item, index) => (
              <li key={index} className="ops-entry">
                <strong>
                  {item.brand} · {item.name}
                </strong>
                <p>{item.reason}</p>
                {item.suggestion && <p>Suggestion · {item.suggestion}</p>}
                <Link to={"/admin/automatic-brand-importer?source=" + encodeURIComponent(item.connection)}>
                  Review {item.brand} →
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

const recoveryCounts = (summary) => [
  ["With reported stock", summary.withStock],
  ["Sold out", summary.soldOut],
  ["Stock unclear", summary.unknown],
];

function RecoveryReasons({ report }) {
  return (
    <ul className="ops-incidents">
      {report.reasons.map((reason) => (
        <li key={reason.code} className="ops-entry">
          <strong>{reason.label} · {number(reason.restricted)}</strong>
          <p>
            {number(reason.withStock)} with stock · {number(reason.soldOut)} sold out ·{" "}
            {number(reason.unknown)} unclear
          </p>
        </li>
      ))}
    </ul>
  );
}

function recoveryAction(brand) {
  if (brand.paused) return "Review sync settings";
  if (brand.missingMRP) return "Review MRP source";
  return {
    feed: "Connect inventory feed",
    units: "Review supplier stock terms",
    price: "Check price source",
    conflict: "Review variant prices",
    stock: "Check stock sync",
    dispatch: "Review supplier dispatch",
  }[brand.reasons[0]?.code] || "Review restrictions";
}

function Recovery({ revision }) {
  const [selection, select] = useState("");
  const { data, error } = useReport("operations/recovery", revision);
  if (!data) return <ReadState error={error} name="purchase restrictions" />;
  if (!data.snapshot) return <p>Awaiting the first purchase check.</p>;
  const { totals, brands, checkedAt, brandCount } = data.snapshot;
  const brand = brands.find((row) => row.connection === selection) || brands[0];
  return (
    <div className="ops-recovery" id="ops-restrictions">
      <div className="ops-flex">
        <h3>Purchase restrictions</h3>
        <small>Checked {time(checkedAt)}</small>
      </div>
      {data.stale && <p role="alert">The purchase check is overdue. These figures may be outdated.</p>}
      <p>
        {number(totals.restricted)} imported listings are visible with buying disabled.
        {" "}Stock refers to the brand’s latest valid report.
      </p>
      <div className="ops-pair">
        <Numbers items={recoveryCounts(totals)} />
        <Numbers items={[
          ["Missing verified MRP", totals.missingMRP],
          ["Buying restored · 24h", totals.recovered24h],
          ["Buying paused · 24h", totals.paused24h],
        ]} />
      </div>
      {!!totals.restricted && (
        <details>
          <summary>Reasons across all brands</summary>
          <p>Each listing is counted once by its main restriction. Missing MRP can overlap another reason.</p>
          <RecoveryReasons report={totals} />
        </details>
      )}
      {brand && (
        <div className="ops-setup">
          {brands.length > 1 ? (
            <label>
              Review a brand
              <select value={brand.connection} onChange={(event) => select(event.target.value)}>
                {brands.map((row) => (
                  <option key={row.connection} value={row.connection}>
                    {row.name} · {number(row.restricted)} restricted
                  </option>
                ))}
              </select>
            </label>
          ) : <strong>{brand.name} · {number(brand.restricted)} restricted</strong>}
          {brandCount > brands.length && (
            <p>Showing {number(brands.length)} of {number(brandCount)} affected connections, ordered by reported stock.</p>
          )}
          {brand.paused && <p>Automatic sync is paused for this brand.</p>}
          {!brand.connected && <p>The original brand connection is missing.</p>}
          <RecoveryReasons report={brand} />
          {!!brand.missingMRP && (
            <p>
              {number(brand.missingMRP)} missing verified MRP. Connect one supplier price list for this brand.
            </p>
          )}
          <p>
            Last 24 hours · {number(brand.recovered24h)} restored · {number(brand.paused24h)} paused
          </p>
          {brand.connected && brand.restricted > 0 && (
            <Link to={"/admin/automatic-brand-importer?source=" + encodeURIComponent(brand.connection)}>
              {recoveryAction(brand)}
              {" for "}{brand.name} →
            </Link>
          )}
          <details>
            <summary>Last successful checks</summary>
            <p>Stock · {time(brand.lastStockSync)}</p>
            <p>Pricing · {time(brand.lastPriceSync)}</p>
            <p>Latest restricted listing check · {time(brand.lastVerified)}</p>
            {brand.lastTransition && <p>Last purchase status change · {time(brand.lastTransition)}</p>}
          </details>
        </div>
      )}
    </div>
  );
}

function CheckoutQuality({ quality }) {
  return (
    <div className="ops-recovery" id="ops-quality">
      <h3>Checkout readiness</h3>
      {!quality ? (
        <p>No checkout sample recorded yet.</p>
      ) : (
        <>
          <p>Sample taken {time(quality.checkedAt)} · Read-only checks of selected listings. No payments attempted.</p>
          <div className="ops-pair">
            <Numbers items={[["Checked", quality.checked], ["Eligible", quality.eligible]]} />
            <Numbers items={[["Held", quality.held], ["Defects", quality.defects]]} />
          </div>
          {!!quality.examples?.length && (
            <ul className="ops-incidents">
              {quality.examples.map(({ productId, name, reason }, i) => (
                <li key={i} className="ops-entry ops-flex">
                  <Link to={"/product/" + encodeURIComponent(productId)}>{name || "Review product"} ↗</Link>
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function Supervisor({ revision, report }) {
  const { data, error } = report;
  const history = useRef(null);
  if (!Array.isArray(data?.recent))
    return (
      <div id="ops-supervisor">
        <ReadState error={error || Boolean(data)} name="operations checks" />
      </div>
    );
  const current = data.recent[0];
  const { stale, errorAt, responses } = data;
  const status = errorAt ? "Check failed" : !current ? "Awaiting first check" :
    stale ? "Check overdue" : current.issues.length ? "Needs review" : "No alerts";
  return (
    <section className="ops-card" aria-labelledby="ops-supervisor">
      <div className="ops-flex">
        <h2 id="ops-supervisor">Operations supervisor</h2>
        <span className="ops-tag" data-state={errorAt ? "Failed" : status === "No alerts" ? "Active" : ""}>
          {status}
        </span>
      </div>
      {errorAt && <p role="alert">Check failed at {time(errorAt)}. Review the operations runner.</p>}
      {current && (
        <>
          <p>Last completed check · {time(current.checkedAt)}{(stale || errorAt) && " · Results may be outdated"}</p>
          <small>Issue groups cleared on this check · {number(current.cleared?.length)}</small>
          {current.issues.length > 0 && (
            <ul className="ops-incidents">
              {current.issues.map((issue) => (
                <li key={issue.code} className="ops-entry">
                  <div className="ops-flex">
                    <strong>{issue.owner} · {number(issue.count)}{issue.more && "+"}</strong>
                    {tools[issue.tool] && <Link to={tools[issue.tool]}>Review {issue.owner.toLowerCase()} →</Link>}
                    {issue.tool === "health" && (
                      issue.code === "quality" ? <a href="#ops-quality">Check examples ↓</a>
                        : issue.code === "payments" ? <Link to={tools.payments}>Check Razorpay →</Link>
                        : <a href="#ops-health">Check worker signals ↓</a>
                    )}
                    {issue.tool === "history" && (
                      <a href="#ops-history" onClick={() => { history.current.open = true; }}>See check history ↓</a>
                    )}
                  </div>
                  <p>{issue.message}</p>
                  <small>First detected · {time(issue.since)}</small>
                </li>
              ))}
            </ul>
          )}
          {!!current.requeued && (
            <p>Restored {number(current.requeued)} sync schedules. Import completion is checked separately.</p>
          )}
        </>
      )}
      <CheckoutQuality quality={data.quality} />
      <Recovery revision={revision} />
      <details ref={history} id="ops-history">
        <summary>Catalogue speed and check history</summary>
        <h3>Catalogue API · previous 15 minutes</h3>
        {responses ? (
          <Numbers items={[
            ["Responses sampled", responses.requests],
            ["Average response (ms)", responses.meanResponseMs],
            ["Responses taking ≥1s", responses.slowResponses],
            ["Server errors", responses.serverErrors],
          ]} />
        ) : <p>No recorded response samples for this period.</p>}
        {data.recent.map((sample) => (
          <div className="ops-entry" key={sample.checkedAt}>
            <strong>{time(sample.checkedAt)}</strong>
            <p>{number(sample.elapsedMs)} ms check · {number(sample.issues.length)} issue groups · {number(sample.requeued)} schedules restored</p>
            {sample.issues.map((issue) => (
              <p key={issue.code}>{issue.owner} · {number(issue.count)}{issue.more && "+"} · {issue.message}</p>
            ))}
            {!!sample.cleared.length && <p>No longer flagged · {sample.cleared.join(", ")}</p>}
          </div>
        ))}
      </details>
    </section>
  );
}

function Workforce({ data, signalTime }) {
  const [review, setReview] = useState(false);
  const { counts } = data;
  const statuses = data.roles.map(r => roleStatus(r, signalTime));
  const total = (status) => number(statuses.filter((value) => value === status).length);
  return (
    <section className="ops-card">
      <div className="ops-flex">
        <h2 id="ops-health">Automation health</h2>
        <Link to="/admin/automation">Catalogue checks →</Link>
      </div>
      <p>Current signals across departments. Some roles share workers. Open a role for its latest activity and tools.</p>
      <p className="ops-workload">
        Processing · {total("Processing")} &nbsp; Needs review · {total("Needs review")} &nbsp; No recent signal · {total("No recent signal")}
      </p>
      <div className="ops-roles">
        {data.roles.map((r, index) => (
          <details key={r.id}>
            <summary>
              <span>{r.name}{r.department && <small>{r.department}</small>}</span>
              <span className="ops-tag" data-state={statuses[index]}>
                {statuses[index]}
              </span>
            </summary>
            <p>{r.detail}</p>
            {r.cadence && <p>Schedule · {r.cadence}</p>}
            <p>
              Last signal · {time(r.heartbeat)}
              <br />
              Last activity · {time(r.lastWork)}
            </p>
            {r.action && <p><strong>{r.action}</strong></p>}
            {r.id === "founder" && <a href="#ops-founder">Review messages ↑</a>}
            {r.id === "speed" && <a href="#ops-speed">Review site speed ↑</a>}
            {r.id === "supervision" && <a href="#ops-supervisor">Review checks ↑</a>}
            {r.id === "quality" && <a href="#ops-quality">Review checkout sample ↑</a>}
            {tools[r.id] && (
              <Link to={tools[r.id]}>
                Open tools <ArrowUpRight size={16} />
              </Link>
            )}
          </details>
        ))}
      </div>
      <h3>Catalogue</h3>
      <div className="ops-pair">
        <Numbers
          items={[
            ["Brands", counts.brands],
            ["Products monitored", counts.products],
            ["Variants", counts.variants],
            ["Restocked today", counts.restocked],
            ["Sold out", counts.sold],
            ["Partly sold out", counts.partial],
            ["Stock unverified", counts.unknown],
            ["Discontinued", counts.discontinued],
          ]}
        />
        <Numbers
          items={[
            ["Visible to customers", counts.visible],
            ["Available to buy", counts.purchasable],
            ["Catalogue only", counts.awaiting],
            ["Missing verified MRP", counts.missingMRP],
            ["Price conflicts", counts.priceConflicts],
            ["Stock anomalies", counts.stockSignals],
            ["Current offers", counts.offers],
          ]}
        />
      </div>
      <details onToggle={(e) => setReview(e.currentTarget.open)}>
        <summary>Catalogue review and suggestions</summary>
        {review && <CatalogueReview />}
      </details>
    </section>
  );
}

function PurchasePreference({ brand, submit, busy }) {
  const [preference, setPreference] = useState(brand.preference);
  // A server without the versioned endpoint cannot safely accept a new mode.
  if (!Number.isSafeInteger(brand.generation) ||
      !["manual", "automatic", "wait"].includes(brand.preference)) return null;
  function save(event) {
    event.preventDefault();
    if (busy || (!brand.enabled && preference !== "manual")) return;
    const values = new FormData(event.currentTarget);
    const waitMinutes = preference === "wait" ? Number(values.get("minutes")) : 0;
    if (preference === "wait" && (!Number.isInteger(waitMinutes) || waitMinutes < 1 || waitMinutes > 1440)) return;
    submit(brand.id + "/preference", "PUT", { preference, waitMinutes, generation: brand.generation });
  }
  return <form onSubmit={save}>
    <h4>Who places the brand order?</h4>
    <div className="ops-fields">
      <label>Purchasing preference
        <select value={preference} onChange={event => setPreference(event.target.value)} disabled={busy}>
          <option value="manual">Manual</option>
          <option value="automatic" disabled={!brand.enabled}>Automatic</option>
          <option value="wait" disabled={!brand.enabled}>Give me time to take over</option>
        </select>
      </label>
      {preference === "wait" && <label>Time to take over (minutes)
        <input name="minutes" type="number" inputMode="numeric" min="1" max="1440" step="1"
          required disabled={busy} defaultValue={brand.waitMinutes || ""} />
      </label>}
    </div>
    <p>{!brand.enabled ? "Manual fulfilment only. Automatic purchasing needs a separately approved policy." :
      preference === "wait" ? "Claim an item in Orders before the countdown ends. After that, eligible items can be ordered automatically within the approved limits." :
      preference === "automatic" ? "Eligible items can be ordered automatically within the approved limits." :
      "Use Orders to take ownership of each item. Submitted supplier orders are unaffected."}</p>
    <button type="submit" disabled={busy || (!brand.enabled && preference !== "manual") ||
        (brand.preference === preference && preference !== "wait")}>Save purchasing preference</button>
  </form>;
}

function LimitsForm({ brand, snapshot, submit, busy }) {
  const [error, setError] = useState("");
  const [approved, setApproved] = useState(false);
  function enable(event) {
    event.preventDefault();
    if (!ready || busy || Date.parse(brand.testedAt) <= Date.now() - 900000)
      return setError("Test the connection again before enabling purchases.");
    try {
      const values = Object.fromEntries(new FormData(event.currentTarget));
      const body = purchasingPolicy({ ...values, approved });
      setError("");
      setApproved(false);
      submit(brand.id, "PUT", body);
    } catch (err) {
      setError(err.message);
    }
  }
  const ready =
    snapshot.liveEnabled &&
    !snapshot.paused &&
    brand.connected &&
    brand.directShipping &&
    Date.parse(brand.testedAt) > Date.now() - 900000;
  return (
    <div className="ops-setup">
      <div className="ops-flex">
        <h3>{brand.brand}</h3>
        <strong>{brand.enabled ? "Policy enabled" : "Policy off"}</strong>
      </div>
      <div className="ops-pair">
        <div>
          <p>
            Ordering API · {brand.connected ? "Connected" : "Not configured"}
            <br />
            Direct shipping · {brand.directShipping ? "Confirmed" : "Unconfirmed"}
            <br />
            Unused connection test · {brand.testedAt ? time(brand.testedAt) : "None"}
            <br />
            Reserved today · {formatPaise(brand.spentTodayPaise)}
          </p>
          {!brand.connected && (
            <p>
              Connect an approved ordering API on the server. Use manual fulfilment until the supplier is
              ready.
            </p>
          )}
          <button
            type="button"
            className="ops-outline"
            disabled={busy || !brand.connected}
            onClick={() => submit(brand.id + "/test", "POST", {})}
          >
            Test connection
          </button>
        </div>
        {brand.enabled && (
          <div>
            <Numbers currency items={limits.map(([key, label]) => [label, brand[key]])} />
            <button
              type="button"
              disabled={busy}
              className="ops-danger"
              onClick={() => submit(brand.id, "PUT", { enabled: false })}
            >
              Disable for {brand.brand}
            </button>
            <p>Disable before changing these limits.</p>
          </div>
        )}
      </div>
      <PurchasePreference key={[brand.id, brand.preference, brand.waitMinutes, brand.generation].join("-")}
        brand={brand} submit={submit} busy={busy} />
      {!brand.enabled && brand.connected && (
        <form
          onSubmit={enable}
          onInput={(event) => {
            if (event.target.type !== "checkbox") setApproved(false);
          }}
        >
          <p>
            Enter rupees. Include gateway charges, taxes, packaging and any other confirmed costs in expenses.
            Enter zero only for confirmed zero costs.
          </p>
          <div className="ops-fields">
            {limits.map(([name, label]) => (
              <label key={name}>
                {label} (₹)
                <input
                  required
                  type="text"
                  name={name}
                  inputMode="decimal"
                  autoComplete="off"
                  defaultValue={Number.isSafeInteger(brand[name]) ? brand[name] / 100 : ""}
                  maxLength={11}
                />
              </label>
            ))}
          </div>
          {!ready && (
            <p>
              Test the connection before entering limits. Enabling requires live spending access, an API test
              within 15 minutes, confirmed direct shipping and no global pause.
            </p>
          )}
          <label className="ops-approval">
            <input
              type="checkbox"
              disabled={!ready || busy}
              checked={approved}
              onChange={(e) => setApproved(e.currentTarget.checked)}
            />
            I confirm the ordering agreement, direct shipping and customer disclosures for {brand.brand}. I
            authorize automatic purchases for new prepaid orders within these limits.
          </label>
          {error && <p role="alert">{error}</p>}
          <button type="submit" disabled={!ready || busy || !approved}>
            Enable automatic purchasing for {brand.brand}
          </button>
        </form>
      )}
    </div>
  );
}

function Spending({ refresh }) {
  const { token } = useAuth();
  const [params] = useSearchParams();
  const linked = params.get("brand") || "";
  const [selected, select] = useState(linked);
  const [revision, invalidate] = useState(0);
  const [notice, notify] = useState(null);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const guard = useRef(new Set());
  const { data, error } = useReport("purchasing", revision + ":" + refresh);
  const brand = data?.brands.find((b) => b.id === selected);
  const paused = data?.paused;
  const enabled = data?.brands.filter((b) => b.enabled) || [];
  const setup = useRef(null);

  useEffect(() => {
    select(linked);
    if (linked) {
      setup.current.open = true;
      setup.current.scrollIntoView({ block: "start" });
    }
  }, [linked]);

  async function submit(path, method, body) {
    const stop = path === "pause" && body.paused;
    const key = stop ? "stop" : "policy";
    if (guard.current.has(key)) return;
    guard.current.add(key);
    const setPending = stop ? setStopping : setBusy;
    setPending(true);
    notify(null);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
      const result = await request(token, "purchasing/" + path, controller.signal, method, body);
      notify({ message: result.message || "Request confirmed." });
    } catch (e) {
      notify({
        error: true,
        message:
          e.name === "AbortError" || e.name === "TypeError"
            ? "No confirmation. Check the current spending status before retrying."
            : e.message,
      });
    } finally {
      clearTimeout(timeout);
      guard.current.delete(key);
      setPending(false);
      invalidate((v) => v + 1);
    }
  }

  const amount = data?.issues.length;
  const locked = stopping || busy;
  return (
    <section className="ops-card ops-spending" id="ops-spending">
      <div className="ops-flex">
        <div>
          <h2>Automatic purchasing</h2>
          <p>
            {purchaseStatus(data)} · {data ? time(data.lastCheck) : "Checking spending controls"}
          </p>
        </div>
        {paused ? (
          <button
            type="button"
            className="ops-outline"
            disabled={locked}
            onClick={() => {
              const scope = enabled.length ? " for " + enabled.map((b) => b.brand).join(", ") : "";
              if (
                window.confirm(
                  "Lift the global pause" +
                    scope +
                    "? Enabled brands can spend within their saved limits when live purchasing is on.",
                )
              )
                submit("pause", "POST", { paused: false });
            }}
          >
            Lift global pause
          </button>
        ) : (
          <button
            type="button"
            className="ops-danger"
            disabled={stopping}
            onClick={() => submit("pause", "POST", { paused: true })}
          >
            <CirclePause size={18} /> {stopping ? "Pausing…" : "Pause automatic purchasing"}
          </button>
        )}
      </div>
      {notice && <p role={notice.error ? "alert" : "status"}>{notice.message}</p>}
      {error && <ReadState error name="purchasing settings" />}
      {paused && (
        <p role="status">
          New purchases are paused for all brands. Orders already submitted may still complete.
        </p>
      )}
      {data && (
        <>
          <div className="ops-flex">
            <p>
              Awaiting review · {number(data.counts.review)} &nbsp; Uncertain ·{" "}
              {number(data.counts.uncertain)} &nbsp; Submitted · {number(data.counts.submitted)}
            </p>
            <Link to="/admin/manual-fulfilment">Manual fulfilment →</Link>
          </div>
          <p>Purchasing funds · Unverified. Spending limits do not confirm the balance.</p>
          {!!amount && (
            <details>
              <summary>View purchasing issues ({amount})</summary>
              <p>
                Do not repurchase an uncertain order. Check with the supplier while GymDrobe reconciles the
                order.
              </p>
              {data.issues.map((issue, i) => (
                <div className="ops-entry" key={i}>
                  <div className="ops-flex">
                    <Link to={orderLink(issue.orderNumber)}>
                      {issue.orderNumber} · {issue.brand}
                    </Link>
                    <span>{issue.status}</span>
                  </div>
                  <p>
                    {issue.reason} · {time(issue.updatedAt)}
                  </p>
                </div>
              ))}
            </details>
          )}
        </>
      )}
      <details ref={setup}>
        <summary>Supplier connections and spending limits</summary>
        {!data ? (
          <ReadState error={error} name="brands" />
        ) : data.brands.length === 0 ? (
          <Link to="/admin/automatic-brand-importer">Connect a brand →</Link>
        ) : (
          <>
            <label>
              Connected brand
              <select
                value={brand ? selected : ""}
                disabled={locked}
                onChange={(event) => {
                  select(event.target.value);
                  notify(null);
                }}
              >
                <option value="">Choose a brand</option>
                {data.brands.map((b) => (
                  <option value={b.id} key={b.id}>
                    {b.brand} · {b.enabled ? "Policy enabled" : "Off"}
                  </option>
                ))}
              </select>
            </label>
            {selected && !brand && (
              <p role="alert">This brand is no longer connected. Choose another brand.</p>
            )}
            {brand && (
              <LimitsForm
                key={[selected, brand.enabled, brand.testedAt, data.paused, data.liveEnabled].join("-")}
                brand={brand}
                snapshot={data}
                busy={locked}
                submit={submit}
              />
            )}
          </>
        )}
      </details>
    </section>
  );
}

function OfficeUpdates({ token, revision }) {
  const [cursors, setCursors] = useState([]);
  const [change, refresh] = useState(0);
  const [outcome, setOutcome] = useState({});
  const sending = useRef(null);
  const before = cursors[cursors.length - 1];
  const inbox = useReport("operations/founder?limit=6" + (before ? "&before=" + encodeURIComponent(before) : ""),
    revision + "/" + change);
  const speed = useReport("operations/performance", revision);
  useEffect(() => () => sending.current?.abort(), []);

  async function update(action, body) {
    if (sending.current) return;
    const controller = new AbortController();
    sending.current = controller;
    const timer = setTimeout(() => controller.abort(), 20000);
    setOutcome({ busy: true });
    try {
      await request(token, "operations/founder/" + action, controller.signal, "POST", body);
      setOutcome({ message: action === "settings" ? "Email preference saved." : "Read status updated." });
      refresh((n) => n + 1);
    } catch {
      setOutcome({ error: "Couldn’t confirm the change. Refresh operations to check the saved status." });
    } finally {
      clearTimeout(timer);
      sending.current = null;
    }
  }

  function navigate(cursor) {
    setOutcome({});
    setCursors((list) => cursor ? list.concat(cursor) : list.slice(0, -1));
  }

  return (
    <div className="ops-updates">
      <FounderInbox report={inbox} time={time} update={update}
        outcome={outcome} navigate={navigate} hasNewer={Boolean(before)} />
      <PerformanceReport report={speed} time={time} />
    </div>
  );
}

function Snapshot({ data }) {
  return (
    <div className="ops-strip">
      {[
        ["finance", formatPaise, [["Payments received", "received"], ["Realized contribution", "realizedContribution"]]],
        ["counts", number, [["Orders received", "orders"], ["Delivered", "delivered"]]],
      ].map(([group, format, rows]) => (
        <dl key={group} className="ops-values">
          {rows.map(([label, field]) => (
            <div key={field}>
              <dt>{label}</dt>
              <dd>{format(data[group][field])}</dd>
              {data.comparison && <dd className="ops-previous">Previous · {format(data.comparison[group]?.[field])}</dd>}
            </div>
          ))}
        </dl>
      ))}
    </div>
  );
}

function Shortcuts({ data, supervisor, signalTime }) {
  const recent = supervisor?.recent?.[0];
  const active = data.roles.filter((role) => ["Active", "Processing"].includes(roleStatus(role, signalTime))).length;
  const issues = recent && !supervisor.stale && !supervisor.errorAt ? number(recent.issues.length) : "—";
  return (
    <nav className="ops-shortcuts" aria-label="Operations shortcuts">
      <a href="#ops-supervisor" className={issues === "0" ? "" : "ops-notice"}>
        <ListChecks size={20} aria-hidden="true" />
        <span>Needs attention<small>Issue groups · {issues}</small></span>
      </a>
      <a href="#ops-departments">
        <Activity size={20} aria-hidden="true" />
        <span>Departments<small>Active roles · {number(active)} of {number(data.roles.length)}</small></span>
      </a>
      <a href="#ops-business">
        <FileChartColumn size={20} aria-hidden="true" />
        <span>Business report<small>Orders to review · {number(data.counts.attention)}</small></span>
      </a>
      <Link to={tools.research}>
        <Plus size={20} aria-hidden="true" />
        <span>Add new brand<small>Connections · {number(data.counts.brands)}</small></span>
      </Link>
    </nav>
  );
}

function greeting(name) {
  const hour = Number(new Date().toLocaleString("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23",
  }));
  const first = typeof name === "string" && name.trim().split(/\s+/)[0];
  return "Good " + (hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening") +
    (first && !first.includes("@") ? ", " + first : "");
}

const workerGroups = [
  ["catalogue", "Brand sync", "Imports, stock, prices and eligible product activation"],
  ["drafts", "Private imports", "Product research and draft processing"],
  ["outreach", "Scheduled outreach", "Shopping reminders, promotional alerts and marketing delivery"],
];

function IdentityReview({brand}) {
  const [show,setShow]=useState(false);
  const {data,error}=useReport(show ? "operations/automation/" + brand.id + "/identity-review" : null,0,false);
  return <div className="identity-review">
    <button className="ops-outline" type="button" aria-expanded={show} onClick={() => setShow(!show)}>
      {show ? "Close review" : "Check conflicting products (" + brand.identityReviews + ")"}
    </button>
    {show && <>
      <p>Ask the brand to identify each product by variant ID. A shared SKU can refer to different products.</p>
      {error ? "Review unavailable" : !data ? "Loading…" : data.rows?.map(row =>
        <details key={row.url}>
          <summary>{row.name} · {row.productId}</summary>
          <a href={row.url} target="_blank" rel="noopener noreferrer">Open original product ↗</a>
          {row.variants.map((v,index)=><p key={index}>{[v.color,v.size,v.sku,v.id].filter(Boolean).join(" · ")}</p>)}
        </details>)}
      {data?.more && <p>Showing the first 100 conflicts.</p>}
    </>}
  </div>;
}

function AutomationControls({ revision, refresh }) {
  const { token } = useAuth();
  const { data, error } = useReport("operations/automation", revision);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [expanded, setExpanded] = useState(false);
  const guard = useRef(false);
  const settings = data?.settings;
  const valid = settings && Number.isSafeInteger(data.revision) &&
    ["automation", ...workerGroups.map(([key]) => key)].every(key => typeof settings[key] === "boolean");
  const master = valid && settings.automation;
  async function save(field, value) {
    if (guard.current || !valid) return;
    if (field === "automation" && !window.confirm(value
      ? "Resume saved automation for new work? Approved brands can place new orders within their spending limits if live purchasing is enabled. Existing pauses remain."
      : "Switch to manual mode? New automated purchases and catalogue changes will stop. Already submitted orders still need reconciliation.")) return;
    guard.current = true;
    setBusy(true);
    setNote("");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      await request(token, "operations/automation", controller.signal, "PUT", { field, value, revision: data.revision });
      setNote("Saved. Checking the current settings…");
    } catch (e) {
      setNote(e.name === "Error" ? e.message : "Change unconfirmed. Check the current settings before retrying.");
    } finally {
      clearTimeout(timeout);
      guard.current = false;
      setBusy(false);
      refresh(n => n + 1);
    }
  }
  useEffect(() => {
    if (data || error) setNote(n => n.startsWith("Saved.") ? "" : n);
  }, [data, error]);
  const spend = !master ? "Manual mode" : data.spendingPaused ? "Spending paused" :
    !data.live ? "Live ordering off" : !data.policies ? "No automatic brands" : "Enabled for approved brands";
  return <section className="ops-card store-control" aria-labelledby="store-mode">
    <div className="ops-flex">
      <div>
        <h2 id="store-mode">Store automation</h2>
        {valid && <p>{master ? "On · Saved rules apply" : "Off · Manual mode"}
          {data.changedAt && " · Changed " + time(data.changedAt)}</p>}
      </div>
      {valid && <button type="button" disabled={busy} onClick={() => save("automation", !master)}>
        {master ? "Switch to manual mode" : "Resume store automation"}
      </button>}
    </div>
    <div role="status">{note || (!valid && (error || data ? "Settings unavailable. Refresh to check the server." : "Checking settings…"))}</div>
    {valid && <>
      <p>Payment checks, order reconciliation and safety alerts continue in manual mode. Check outstanding orders before buying from a supplier.</p>
      <div className="store-summary">
        <div><strong>Supplier purchases</strong><span>{spend}</span></div>
        <div><strong>In flight or awaiting confirmation</strong><span>{number(data.locked)}</span></div>
        <div><a href="#ops-spending">Spending controls</a><Link to="/admin/manual-fulfilment">Open manual orders →</Link></div>
      </div>
      <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
        <summary>Manage workers and brand checks</summary>
        {workerGroups.map(([key, title, detail]) => <div className="store-row" key={key}>
          <div><strong>{title}</strong><p>{detail}</p></div>
          <button type="button" role="switch" aria-label={title} aria-checked={master && settings[key]}
            disabled={busy || !master} onClick={() => save(key, !settings[key])}>
            {master ? settings[key] ? "On" : "Off" : settings[key] ? "Paused" : "Off"}
          </button>
        </div>)}
        <p>These switches control permission to run. Check actual progress below. Changes take effect at safe checkpoints.</p>
        {data.brands?.map(brand => <div className="store-row" key={brand.id}>
          <div><strong>{brand.name} · {brand.state}</strong>
            <p>Stock · {time(brand.stock)}<br />Prices · {time(brand.price)}</p>
            {brand.identityReviews > 0 && <IdentityReview brand={brand} />}
            {brand.lastRead && <p>Last page read · {time(brand.lastRead)}</p>}
            {master && settings.catalogue && brand.next && <p>Next check · {time(brand.next)}</p>}
          </div>
          <Link to={"/admin/automatic-brand-importer?source=" + encodeURIComponent(brand.id)}>Review brand →</Link>
        </div>)}
      </details>
    </>}
  </section>;
}

function StoreRecovery({token,refresh}){
  const [health,show] = useState(null), [plan,review] = useState(null);
  const [message,say]=useState(""),[busy,wait]=useState(false);
  const locked=useRef(false);
  async function run(action){
    if(locked.current)return;
    locked.current=true;wait(true);say("");review(null);
    try{
      if(action==="health"){
        const {checkStore}=await import("../utils/storeRecovery.js");
        const next=await checkStore(location.origin,base.split("/admin/")[0]);
        show(next);
        if(!next.healthy)say("Service or quote unavailable. Check the independent report and provider status. Hosting restrictions require owner action.");
        refresh(r=>r+1);
      }else if(action==="preview"){
        const next=await request(token,"operations/schedule-recovery",AbortSignal.timeout(12000));
        if(next.paused)say("Recovery paused or controls unavailable.");
        else if(!next.tasks.length)say("No missing schedules eligible for safe recovery.");
        else review(next);
      }else if(plan){
        const result=await request(token,"operations/schedule-recovery",AbortSignal.timeout(15000),"POST",{fingerprint:plan.fingerprint});
        say(result.changed+" schedule(s) restored. Check the next completed stock and price sync.");
        refresh(r=>r+1);
      }
    }catch{say("Recovery unavailable. Review service status and refresh schedules before retrying.")}
    finally{locked.current=false;wait(false)}
  }
  return <section className="ops-card ops-recovery" aria-label="Store recovery">
    <h2>Store recovery</h2>
    <p>Check public pages, product data and a checkout quote. Schedule repair only restores approved missing syncs.</p>
    <div className="ops-controls">
      <button disabled={busy} className="ops-outline" onClick={()=>run("health")}>Run health check</button>
      <button disabled={busy} className="ops-outline" onClick={()=>run("preview")}>Recover safe tasks</button>
      <a target="_blank" rel="noreferrer" href="https://github.com/favas5291-coder/gym-store/actions/workflows/store-recovery.yml">Independent reports</a>
    </div>
    {health && <div><p>Last check · {time(health.at)}</p>{health.rows.map(row=>
      <p key={row.name}>{row.name} · {row.result} {row.status||""} {row.ms!=null && "· "+row.ms+" ms"}</p>)}</div>}
    {plan && <div><p>Preview · Restore missing schedules for {plan.tasks.map(b=>b.name).join(", ")}?</p>
      <button className="ops-outline" onClick={()=>run("apply")}>Confirm schedule recovery</button>
      <button className="ops-outline" onClick={()=>review(null)}>Cancel</button></div>}
    {(busy||message) && <p role="status">{busy?"Checking…":message}</p>}
  </section>;
}

export default function OperationsPage() {
  const { user, token } = useAuth();
  const [period, setPeriod] = useState("today");
  const [revision, refresh] = useState(0);
  const { data, error } = useReport("operations?period=" + period, revision);
  const supervisor = useReport("operations/supervisor?limit=10", revision);
  const signalTime = useSignalTime(data);
  const ready = data?.counts && data?.finance && Array.isArray(data?.roles);
  return (
    <div className="ops-page">
      <header className="ops-flex">
        <div>
          <h1>GymDrobe Command Centre</h1>
          <p className="ops-greeting">{greeting(user?.name)}{ready && " · Updated " + time(data.asOf)}</p>
        </div>
        <div className="ops-controls">
          <div role="group" aria-label="Report period">
            {[
              ["today", "Today"],
              ["week", "This week"],
              ["month", "This month"],
              ["year", "This year"],
            ].map(([key, label]) => (
              <button key={key} type="button" onClick={() => setPeriod(key)} aria-pressed={period === key}>
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="ops-outline"
            aria-label="Refresh operations"
            onClick={() => refresh((r) => r + 1)}
          >
            <RefreshCw size={17} />
          </button>
        </div>
      </header>
      <StoreRecovery token={token} refresh={refresh}/>
      <AutomationControls revision={revision} refresh={refresh} />
      {ready ? (
        <>
          <Snapshot data={data} />
          <Shortcuts data={data} supervisor={supervisor.data} signalTime={signalTime} />
        </>
      ) : (
        <ReadState error={error || Boolean(data)} name="business overview" />
      )}
      <Spending refresh={revision} />
      {token && <OfficeUpdates key={user?.id || user?._id} token={token} revision={revision} />}
      {ready && <DepartmentCases dispatch={data.dispatch} asOf={data.asOf} signalTime={signalTime} />}
      <Supervisor revision={revision} report={supervisor} />
      {ready && (
        <>
          <Workforce data={data} signalTime={signalTime} />
          <Business data={data} period={period} revision={revision} />
        </>
      )}
      <footer>
        <ShieldCheck size={18} /> Admin only · Times shown in India Standard Time
      </footer>
    </div>
  );
}
