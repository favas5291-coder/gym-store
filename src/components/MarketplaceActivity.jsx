import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, ChevronDown, ChevronRight, RefreshCw, X } from "lucide-react";
import { getMarketplaceActivity } from "../services/adminApi.js";
import { count, stamp } from "../utils/salesReadiness.js";
import { activityQuery, indiaDate, jobView, periods, rangeError, workerStatus } from "../utils/marketplaceActivity.js";
import "./MarketplaceActivity.css";

const clock = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short",
  hour: "numeric", minute: "2-digit", second: "2-digit",
});
const labels = {
  imported: "Products imported", adding: "Adding now", shoppable: "Shoppable products",
  discovered: "Products discovered", queued: "Queued to add", visible: "Visible products",
  variants: "Shoppable variants", sold: "Sold out", held: "Held for review",
  mrp: "Awaiting MRP", unknown: "Stock unconfirmed", errors: "Technical errors",
  activated: "Activated", updated: "Updated", inspected: "Last inspected",
};
const main = ["imported", "added", "adding", "shoppable"];
const other = ["brands", "discovered", "queued", "visible", "variants", "sold", "held", "mrp", "unknown", "errors"];
const brandUrl = id => "/admin/automatic-brand-importer?source=" + encodeURIComponent(id);

// One request at a time, only while the page is visible. Closing a product
// list drops its page from future reads. No polling request schedules work.
function useActivity(token, filters, selection, running) {
  const [state, setState] = useState({});
  const [revision, refresh] = useState(0);
  const query = selection ? filters + "&metric=" + selection.metric + "&page=" + selection.page : filters;
  useEffect(() => {
    if (!token || !filters) return;
    let timer, pending;
    function stop() {
      clearTimeout(timer);
      pending?.abort();
      pending = null;
    }
    async function load() {
      stop();
      if (document.hidden) return;
      const controller = new AbortController();
      pending = controller;
      const timeout = setTimeout(() => controller.abort(), 20000);
      let delay = 15000;
      try {
        const data = await getMarketplaceActivity(token, query, controller.signal);
        if (controller !== pending) return;
        setState({ token, filters, query, data, brands: data.brands });
        if (running || data.jobs.some(job => job.active)) delay = 3000;
      } catch (error) {
        if (controller !== pending) return;
        const denied = error.status === 401 || error.status === 403;
        if (denied) delay = 0;
        setState(last => ({
          token, filters, query, error: denied ? "Sign in as an administrator to see activity." :
            "Couldn’t refresh marketplace activity. Retrying automatically.",
          brands: !denied && last.token === token ? last.brands : null,
          data: !denied && last.token === token && last.filters === filters ? last.data : null,
        }));
      } finally {
        clearTimeout(timeout);
        if (controller === pending && delay) timer = setTimeout(load, delay);
      }
    }
    timer = setTimeout(load, 0);
    document.addEventListener("visibilitychange", load);
    return () => { stop(); document.removeEventListener("visibilitychange", load); };
  }, [token, filters, query, revision, running]);
  const sameUser = state.token === token;
  return {
    reload: () => refresh(r => r + 1),
    brands: sameUser ? state.brands : null,
    data: sameUser && state.filters === filters ? state.data : null,
    loaded: sameUser && state.query === query,
    error: sameUser && state.filters === filters ? state.error : "",
  };
}

function ActivityJobs({ data, error, close }) {
  return <>
    {!data.jobs.length && <p>No matching brands.</p>}
    {data.jobs.map(job => {
      const view = jobView(job);
      return <div className="gdlive-job" key={job.brand}>
        <div className="gdlive-bar">
          <Link onClick={close} to={brandUrl(job.brand)}>{job.name}</Link>
          <strong>{error ? "Last recorded" : view.status}{!error && view.percent !== null && " · " + view.percent + "%"}</strong>
        </div>
        {view.percent !== null && !error && <progress aria-label={job.name + " scan"} max={view.expected} value={view.checked} />}
        {job.current && <p>{error ? "Last product" : "Current product"} · {job.current}</p>}
        {job.id && <p>{view.title} · {count(view.checked)}{view.expected !== null && " of " + count(view.expected)} inspected
          {view.speed && " · " + view.speed} · {count(job.errors)} errors &amp; skips</p>}
        {job.id && <>
          {(job.adding > 0 || job.queued > 0) && <p>{count(job.adding)} adding · {count(job.queued)} queued to add</p>}
          {(job.activatedProducts != null || job.activatedVariants != null) && <p>Activated · {count(job.activatedProducts)} products · {count(job.activatedVariants)} variants</p>}
          <p>Started · {stamp(job.startedAt)}{job.finishedAt && <><br />Finished · {stamp(job.finishedAt)}</>}</p>
        </>}
        <p>Last stock sync · {stamp(job.lastSuccess)}<br />Next check · {stamp(job.nextRun)}</p>
      </div>;
    })}
    <h4>Automation workers</h4>
    {!data.workers.length && <p>No worker signals received.</p>}
    {data.workers.map(worker => <div className="gdlive-job" key={worker.id}>
      <div className="gdlive-bar">
        <strong>{worker.id === "pricing" ? "Pricing" : worker.id === "inventory" ? "Inventory" : worker.id}</strong>
        <span>{error ? "Update unavailable" : workerStatus(worker, data.asOf)}</span>
      </div>
      <p>Heartbeat · {stamp(worker.heartbeat)}<br />Last work · {stamp(worker.lastWork)}</p>
    </div>)}
    <Link to="/admin/operations" onClick={close}>See department assignments →</Link>
  </>;
}

function ActivityDialog({ title, selection, close, setPage, report }) {
  const ref = useRef(null);
  const content = useRef(null);
  const { data, loaded, error } = report;
  const detail = data?.detail;
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => { content.current.scrollTop = 0; }, [selection.page]);
  const jobs = selection.metric === "brands";
  return <dialog ref={ref} aria-labelledby="gdlive-title" className="gdlive-dialog" onCancel={close}>
    <div className="gdlive-bar">
      <h3 id="gdlive-title">{title}</h3>
      <button type="button" aria-label="Close activity" onClick={close}><X size={20} /></button>
    </div>
    <div className="gdlive-results" ref={content}>
      {error && <p role="alert">{error}</p>}
      {jobs ? data && <ActivityJobs data={data} error={error} close={close} /> :
        !loaded ? <p role="status">Loading products…</p> :
        error ? null :
        detail?.metric !== selection.metric ? <p role="alert">Product details unavailable.</p> :
        <>{selection.metric === "variants" && <p>Shoppable variants by product</p>}
          <p role="status">{detail.total === 0 ? "No matching products." :
            count(detail.total) + (detail.total === 1 ? " product" : " products") + " · Page " + detail.page + " of " + detail.pages}</p>
          <ul>{detail.rows.map(row => <li key={row.brand + "-" + row.id}>
            <small>{row.brandName} · {row.state}</small>
            <strong>{row.visible && row.productId ?
              <Link to={"/product/" + encodeURIComponent(row.productId)}>{row.name}</Link> : row.name}</strong>
            {selection.metric === "variants" && <p>Shoppable variants · {count(row.variants)}</p>}
            {row.reason && <p>{row.reason}</p>}
            {row.next && <p>{row.next}</p>}
            <div className="gdlive-bar">
              <small>{[row.owner, row.at && stamp(row.at)].filter(Boolean).join(" · ")}</small>
              <Link onClick={close} to={brandUrl(row.brand) + (selection.metric === "mrp" ? "&missingEvidence=1" : "")}>
                Review brand →
              </Link>
            </div>
          </li>)}</ul>
        </>}
    </div>
    {!jobs && detail?.pages > 1 && <div className="gdlive-bar gdlive-pager">
      <button type="button" onClick={() => setPage(detail.page - 1)} disabled={!loaded || detail.page <= 1}>Previous</button>
      <button type="button" onClick={() => setPage(detail.page + 1)} disabled={!loaded || detail.page >= detail.pages}>Next</button>
    </div>}
  </dialog>;
}

export default function MarketplaceActivity({ token, source = "", running = false }) {
  const today = indiaDate();
  const [filters, set] = useState({ period: "today", brand: source, from: today, to: today, active: false });
  const [selection, open] = useState(null);
  const [more, expand] = useState(false);
  const field = name => ({ value: filters[name], onChange: e => set({ ...filters, [name]: e.target.value }) });
  const invalid = rangeError(filters, today);
  const report = useActivity(token, invalid ? "" : activityQuery(filters), selection?.metric === "brands" ? null : selection, running);
  const { data, error, brands } = report;
  const label = key => {
    if (key === "brands") return "Brands";
    if (key === "added") return filters.period === "today" ? "Added today" :
      filters.period === "yesterday" ? "Added yesterday" : "Added in period";
    return labels[key];
  };
  const show = metric => open({ metric, page: 1 });
  const tile = key => <button type="button" key={key} aria-haspopup="dialog"
    onClick={() => show(key)} disabled={!data} className="gdlive-count">
    <span>{label(key)}</span>
    <strong>{data ? count(data.counts[key]) : "—"}</strong>
    <ChevronRight size={16} aria-hidden="true" />
  </button>;
  const active = data?.jobs.filter(job => job.active).length;
  return <section className="gdlive-activity" id="marketplace-activity" aria-labelledby="gdlive-heading">
    <div className="gdlive-bar">
      <h2 id="gdlive-heading">Live Marketplace Operations</h2>
      <div className="gdlive-tools">
        {data && <small>{error ? "Last saved" : "Updated"} · {clock.format(new Date(data.asOf))} IST</small>}
        <button type="button" aria-label="Refresh marketplace activity" onClick={report.reload} disabled={!!invalid}>
          <RefreshCw size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
    <div className="gdlive-filters">
      {!source && <select aria-label="Filter by brand" {...field("brand")}>
        <option value="">All brands</option>
        {brands?.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>}
      <select aria-label="Activity period in India" {...field("period")}>
        {Object.entries(periods).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
      {filters.period === "custom" && <>
        <label>From<input type="date" max={today} {...field("from")} /></label>
        <label>Through<input type="date" min={filters.from} max={today} {...field("to")} /></label>
      </>}
      <label className="gdlive-current"><input type="checkbox" checked={filters.active}
        onChange={e => set({ ...filters, active: e.target.checked })} />Brands processing now</label>
    </div>
    {(invalid || error) ? <p role="alert">{invalid || error}</p> :
      !data && <p role="status">Checking marketplace activity…</p>}
    <div className="gdlive-primary">{main.map(tile)}</div>
    <div className="gdlive-bar gdlive-actions">
      <button type="button" aria-expanded={more} aria-controls="gdlive-metrics" onClick={() => expand(!more)}>
        {more ? "Hide metrics" : "All metrics"}<ChevronDown size={16} aria-hidden="true" />
      </button>
      <button type="button" disabled={!data} aria-haspopup="dialog" onClick={() => show("brands")}>
        <Activity size={17} aria-hidden="true" />View activity{data && !error ? " · " + active + (active === 1 ? " job" : " jobs") : ""}
      </button>
    </div>
    <div id="gdlive-metrics" hidden={!more}>
      <h3>Product activity · {periods[filters.period]} (IST)</h3>
      <div className="gdlive-secondary">{["activated", "updated", "inspected"].map(tile)}</div>
      <h3>Current catalogue</h3>
      <div className="gdlive-secondary">{other.map(tile)}</div>
      <p>Counts can overlap. Adding now and queued to add count new products in the current batches only.
        Last inspected counts products whose most recent check falls in the selected period.</p>
    </div>
    {selection && <ActivityDialog title={selection.metric === "brands" ? "Brands and workers" : label(selection.metric)}
      selection={selection} report={report} close={() => open(null)}
      setPage={page => open({ ...selection, page })} />}
  </section>;
}
