import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, ChevronDown, ChevronRight, RefreshCw, X } from "lucide-react";
import { getMarketplaceActivity } from "../services/adminApi.js";
import { count, stamp } from "../utils/salesReadiness.js";
import { activityQuery, indiaDate, jobView, oldestReadyJob, periods, rangeError, workerStatus } from "../utils/marketplaceActivity.js";
import "./MarketplaceActivity.css";

const clock = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short",
  hour: "numeric", minute: "2-digit", second: "2-digit",
});
const labels = {
  attention: "Needs action", imported: "Products imported", adding: "Adding now", shoppable: "Shoppable products",
  discovered: "Products discovered", queued: "Queued to add", visible: "Visible products",
  variants: "Shoppable variants", sold: "Sold out", held: "Held for review",
  mrp: "Awaiting MRP", unknown: "Stock unconfirmed", errors: "Technical errors",
  activated: "Activated", updated: "Updated", inspected: "Last inspected",
};
const main = ["imported", "added", "adding", "shoppable", "attention"];
const restrictions = {
  mrp: "Missing MRP", approval: "Publication approval", conflict: "Price conflict",
  identity: "Product matching", stock: "Stock verification", source: "Source verification",
  dispatch: "Supplier or dispatch", photo: "Missing photo", link: "Missing link",
  protected: "Protected", retired: "Discontinued", other: "Other review",
};
const methods = { bulk: "Bulk catalogue", page: "Product page" };
const stages = {
  detection: "Platform detection", verification: "Product verification",
  retry: "Item retry", import: "Catalogue import", complete: "Finished",
};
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
  const waiting = !error && oldestReadyJob(data.jobs, data.asOf);
  return <>
    {waiting && <p>Longest queue wait · {waiting.name} · {count(waiting.seconds)} seconds</p>}
    {!data.jobs.length && <p>No matching brands.</p>}
    {data.jobs.map(job => {
      const view = jobView(job);
      return <div className="gdlive-job" key={job.brand}>
        <div className="gdlive-bar">
          <Link onClick={close} to={brandUrl(job.brand)}>{job.name}</Link>
          <strong>{error ? "Last recorded" : view.status}{!error && view.percent !== null && " · " + view.percent + "%"}</strong>
        </div>
        {!error && job.nextAction && <p><strong>Next step</strong> · {job.nextAction}</p>}
        {view.percent !== null && !error && <progress aria-label={job.name + " scan"} max={view.expected} value={view.checked} />}
        {job.current && <p>{error ? "Last product" : "Current product"} · {job.current}</p>}
        {job.id && <p>{view.title} · {count(view.checked)}{view.expected !== null && " of " + count(view.expected)} inspected
          {view.speed && " · " + view.speed} · {count(job.errors)} errors &amp; skips</p>}
        {job.id && <>
          {(job.adding > 0 || job.queued > 0) && <p>{count(job.adding)} adding · {count(job.queued)} queued to add</p>}
          {(job.activatedProducts != null || job.activatedVariants != null) && <p>Activated · {count(job.activatedProducts)} products · {count(job.activatedVariants)} variants</p>}
          {job.stage && stages[job.stage] && <p>Stage · {stages[job.stage]}</p>}
          {(job.methodA != null || job.methodB != null) && <>
            <p>Bulk catalogue · {count(job.methodA)} · Product pages · {count(job.methodB)}<br />
              Recovered · {count(job.recovered)} · Duplicates skipped · {count(job.duplicates)}</p>
            <small>Methods can overlap. A product may need both checks.</small>
          </>}
          {job.imported != null && <p>Imported · {count(job.imported)} · Updated · {count(job.updated)}<br />
            Skipped · {count(job.skipped)} · For review · {count(job.review)}</p>}
          <p>Started · {stamp(job.startedAt)}{job.finishedAt && <><br />Finished · {stamp(job.finishedAt)}</>}</p>
        </>}
        <p>Last stock sync · {stamp(job.lastSuccess)}<br />
          Last price sync · {stamp(job.lastPrice)}<br />Next check · {stamp(job.nextRun)}</p>
      </div>;
    })}
    <h4>Automation workers</h4>
    {!data.workers.length && <p>No worker signals received.</p>}
    {data.workers.map(worker => <div className="gdlive-job" key={worker.id}>
      <div className="gdlive-bar">
        <strong>{worker.id === "pricing" ? "Pricing" : worker.id === "inventory" ? "Inventory" : worker.id}</strong>
        <span>{error ? "Update unavailable" : workerStatus(worker, data.asOf)}</span>
      </div>
      {worker.delayed > 0 && <p>Refresh delayed · {count(worker.delayed)} of {count(worker.brands)} brands</p>}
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
            <small>{[row.brandName, row.state, methods[row.method]].filter(Boolean).join(" · ")}</small>
            <strong>{row.visible && row.productId ?
              <Link to={"/product/" + encodeURIComponent(row.productId)}>{row.name}</Link> : row.name}</strong>
            {selection.metric === "variants" && <p>Shoppable variants · {count(row.variants)}</p>}
            {row.reason && <p>{row.reason}</p>}
            {row.next && <p>{row.next}</p>}
            <div className="gdlive-bar">
              <small>{[row.owner, row.at && stamp(row.at)].filter(Boolean).join(" · ")}</small>
              <Link onClick={close} to={brandUrl(row.brand) + (selection.metric === "mrp" || row.restriction === "mrp" ? "&missingEvidence=1" : "")}>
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

// The existing order monitor counts lines across the store, independently
// of the brand and date filters. Only request it while metrics are open.
function PurchaseSignals({ token, request }) {
  const [report, set] = useState(null);
  useEffect(() => {
    let timer, controller;
    const refresh = async () => {
      clearTimeout(timer);
      controller?.abort();
      controller = null;
      if (document.hidden) return;
      const current = new AbortController();
      controller = current;
      const timeout = setTimeout(() => current.abort(), 15000);
      try {
        const response = await request(token, "/automation", "GET", null, current.signal);
        if (current === controller) set({ token, orders: response.orders });
      } catch {
        if (current === controller) set({ token });
      } finally {
        clearTimeout(timeout);
        if (current === controller) timer = setTimeout(refresh, 60000);
      }
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      clearTimeout(timer);
      controller?.abort();
      controller = null;
    };
  }, [token, request]);
  const orders = report?.token === token && report.orders;
  return <section>
    <h3>Manual purchases · All brands</h3>
    {orders ? <>
      <div className="gdlive-bar">
        <Link to="/admin/manual-fulfilment">Awaiting purchase · {count(orders.pending)} {orders.pending === 1 ? "item" : "items"}</Link>
        <Link to="/admin/manual-fulfilment">At risk · {count(orders.urgent)} {orders.urgent === 1 ? "item" : "items"}</Link>
      </div>
      <small>Last order check · {orders.lastCheck ? stamp(orders.lastCheck) : "Not checked"}</small>
    </> : report ? <Link to="/admin/manual-fulfilment">Review orders · Counts unavailable</Link> :
      <p role="status">Checking orders…</p>}
  </section>;
}

const emptyProductFilters = { search: "", method: "", restriction: "", job: "" };

function ProductFilters({ jobs, value, apply }) {
  const [draft, setDraft] = useState(value);
  const field = name => ({ value: draft[name],
    onChange: event => setDraft({ ...draft, [name]: event.target.value }) });
  const active = Object.keys(emptyProductFilters).filter(key => value[key]).length;
  const known = jobs.filter(job => /^[a-f0-9]{24}$/.test(job.id));
  return <details className="gdlive-refine">
    <summary>Product filters{active ? " · " + active + " active" : ""}</summary>
    <form className="gdlive-fields" onSubmit={event => {
      event.preventDefault();
      apply({ ...draft, search: draft.search.trim() });
    }}>
      <label>Product or SKU<input type="search" maxLength={100} {...field("search")} /></label>
      <label>Last import method<select {...field("method")}>
        <option value="">All methods</option>
        {Object.entries(methods).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Restriction<select {...field("restriction")}>
        <option value="">All restrictions</option>
        {Object.entries(restrictions).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Last job<select {...field("job")}>
        <option value="">All jobs</option>
        {draft.job && !known.some(job => job.id === draft.job) &&
          <option value={draft.job}>Previous job · {draft.job.slice(-6)}</option>}
        {known.map(job => <option key={job.id} value={job.id}>{job.name} · {job.id.slice(-6)}</option>)}
      </select></label>
      <div className="gdlive-bar">
        <button type="submit">Apply filters</button>
        <button type="button" onClick={() => {setDraft(emptyProductFilters); apply(emptyProductFilters);}}>
          Clear filters
        </button>
      </div>
    </form>
    <p>Filters apply to product counts and lists. Job and method use the latest saved observation.
      Jobs and workers still show all activity for the selected brands.</p>
  </details>;
}

export default function MarketplaceActivity({ token, source = "", running = false, request, unchecked = false }) {
  const today = indiaDate();
  const [filters, set] = useState({ period: "today", brand: source, from: today, to: today, active: false });
  const [productFilters, setProductFilters] = useState(emptyProductFilters);
  const [selection, open] = useState(null);
  const [more, expand] = useState(false);
  const field = name => ({ value: filters[name], onChange: e => {
    set({ ...filters, [name]: e.target.value });
    if (name === "brand") setProductFilters(state => ({ ...state, job: "" }));
  } });
  const invalid = rangeError(filters, today);
  const report = useActivity(token, invalid ? "" : activityQuery({ ...filters, ...productFilters }), selection?.metric === "brands" ? null : selection, running);
  const { data, error, brands } = report;
  const label = key => {
    if (key === "brands") return "Brands";
    if (key === "shoppable" && !unchecked) return "Shoppable now";
    if (key === "added") return filters.period === "today" ? "Products added today" :
      filters.period === "yesterday" ? "Added yesterday" : "Added in period";
    return labels[key];
  };
  const show = metric => open({ metric, page: 1 });
  const tile = key => {
    // Store creation events are counts even before the first scan. Stock,
    // verification and source coverage require measured product records.
    const unknown = (key === "attention" && data?.counts.attention == null) ||
      unchecked && data?.counts.imported === 0 && !data?.counts.discovered &&
      ["shoppable", "variants", "sold", "held", "mrp", "unknown", "visible", "discovered", "attention"].includes(key);
    return <button type="button" key={key} aria-haspopup="dialog"
      onClick={() => show(key)} disabled={!data || unknown} className="gdlive-count">
      <span>{label(key)}</span>
      {unknown ? <small>Not checked</small> : <strong>{data ? count(data.counts[key]) : "—"}</strong>}
      {!unknown && <ChevronRight size={16} aria-hidden="true" />}
    </button>;
  };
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
    <ProductFilters key={filters.brand} jobs={data?.jobs || []}
      value={productFilters} apply={setProductFilters} />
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
      {source && data && <>
        <button type="button" aria-haspopup="dialog" onClick={() => show("brands")}>
          Worker health · {error ? "Update unavailable" : data.workers.length ?
            data.workers.map(worker => worker.id + " · " + workerStatus(worker, data.asOf)).join(" · ") : "No signals"}
        </button>
        {more && request && <PurchaseSignals token={token} request={request} />}
      </>}
      <h3>Product activity · {periods[filters.period]} (IST)</h3>
      <div className="gdlive-secondary">{["activated", "updated", "inspected"].map(tile)}</div>
      <h3>Current catalogue</h3>
      <div className="gdlive-secondary gdlive-catalogue">{other.map(tile)}</div>
      <p>Counts can overlap. Adding now and queued to add count new products in the current batches only.
        Last inspected counts products whose most recent check falls in the selected period.
        Needs action includes incomplete options and failed imports, excluding protected and discontinued products.</p>
      <div className="gdlive-bar">
        <Link to="/admin/operations">Review incidents and checkout →</Link>
        <Link to="/admin/operations#ops-speed">Site speed and import capacity →</Link>
      </div>
    </div>
    {selection && <ActivityDialog title={selection.metric === "brands" ? "Brands and workers" : label(selection.metric)}
      selection={selection} report={report} close={() => open(null)}
      setPage={page => open({ ...selection, page })} />}
  </section>;
}
