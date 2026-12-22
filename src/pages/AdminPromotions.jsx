import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { requestPromotions } from "../services/adminApi.js";
import { getAdminBrands } from "../services/productApi.js";
import { editCampaign, newCampaign, placements, rate, toIST } from "../utils/brandPromotions.js";
import PromotionEditor from "../components/PromotionEditor.jsx";
import "./AdminPromotions.css";

const date = value => toIST(value).replace("T", " ") || "Open";
const total = (rows, key) => rows.every(row => Number.isFinite(row.metrics?.[key]))
  ? rows.reduce((sum, row) => sum + row.metrics[key], 0) : null;

function Campaign({ row, paused, edit, transition, busy }) {
  const state = row.state;
  const inactive = ["expired", "ended"].includes(row.status);
  const scheduled = Date.parse(row.startsAt) > Date.now();
  const action = (verb, label, primary = false) => <button disabled={busy} className={primary ? "bp-primary" : ""}
    onClick={() => transition(row, verb, label)}>{label}</button>;
  return <article className="bp-panel bp-entry">
    <div>
      <div className="bp-actions">
        <span className={"bp-status bp-" + row.status}>{row.status}</span>
        <strong>{row.brand}</strong>
        {row.sponsored && <small>Sponsored</small>}
      </div>
      <h2>{row.name}</h2>
      <p>{row.headline}</p>
      <p>{row.placements.map(slot => placements[slot]).join(" · ") || "No placements"} · Priority {row.priority}</p>
      <p>{date(row.startsAt)} — {date(row.endsAt)} IST</p>
      {row.conflicts?.length > 0 && <p className="bp-warning">Overlap with {row.conflicts.join(", ")}</p>}
    </div>
    <div>
      <dl className="bp-numbers">
        <div><dt>Views</dt><dd>{row.metrics?.impressions ?? "—"}</dd></div>
        <div><dt>Clicks</dt><dd>{row.metrics?.clicks ?? "—"}</dd></div>
        <div><dt>CTR</dt><dd>{rate(row.metrics)}</dd></div>
      </dl>
      <div className="bp-actions">
        {state === "draft" && action("publish", scheduled ? "Schedule" : "Publish now", true)}
        {!inactive && state === "published" && action("pause", "Pause")}
        {!inactive && state === "paused" && action("resume", "Resume", true)}
        {!inactive && <button disabled={busy} onClick={() => edit(row)}>Edit & preview</button>}
        <button disabled={busy} onClick={() => edit(row, true)}>Duplicate</button>
        {!inactive && ["published", "paused"].includes(state) && action("end", "End campaign")}
        {!paused && row.status === "active" && <Link to={"/promotions/" + row._id}>View collection ↗</Link>}
      </div>
    </div>
  </article>;
}

export default function AdminPromotions() {
  const { token } = useAuth();
  const [params] = useSearchParams();
  const shortcutBrand = params.get("brand")?.trim().slice(0, 100);
  const [editor, setEditor] = useState(() => shortcutBrand ? newCampaign(shortcutBrand) : null);
  const [board, setBoard] = useState(null);
  const [brands, setBrands] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const lock = useRef(false);
  const top = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    getAdminBrands(token, controller.signal).then(list => {
      if (!controller.signal.aborted && Array.isArray(list)) setBrands(list);
    }).catch(() => { /* The editor also accepts an exact brand name. */ });
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    setBoard(null);
    setError("");
    requestPromotions(token, "", { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(data?.campaigns) || typeof data.paused !== "boolean") throw Error("Campaign status is unavailable.");
      setBoard(data);
    }).catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [token, reload]);

  function open(row, duplicate = false) {
    setError("");
    setNotice("");
    setEditor(row ? { ...editCampaign(row, duplicate), status: row.status } : newCampaign());
    top.current?.focus();
  }

  async function mutate(path, method, body, message) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await requestPromotions(token, path, { method, body });
      setNotice(message);
      if (editor) {
        setEditor(null);
        setSearch("");
        setFilter("all");
      }
      setReload(last => last + 1);
    } catch (err) {
      setError(err.status === 409 ? err.message + " Refresh and review the current version before retrying." : err.message);
    } finally {
      setBusy(false);
      lock.current = false;
      top.current?.focus();
    }
  }

  function transition(row, action, label) {
    const review = ["publish", "resume"].includes(action) ? "\nConfirm you have rights to this artwork and have verified the copy and any sponsorship disclosure." : "";
    if (["publish", "resume"].includes(action) && row.placements.includes("category") && !row.category) {
      setError("Choose a category or remove the category placement before publishing.");
      top.current?.focus();
      return;
    }
    if (window.confirm(label + " “" + row.name + "”?" + review)) {
      mutate("/" + row._id, "PATCH", { action, version: row.version }, "Campaign updated.");
    }
  }

  const rows = board?.campaigns ?? [];
  const shown = rows.filter(row => (filter === "all" || row.status === filter) &&
    (row.brand + " " + row.name).toLowerCase().includes(search.trim().toLowerCase()));
  const upcoming = rows.filter(row => row.status === "scheduled").sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  return <section className="page bp-centre">
    <Link to="/admin">← Admin dashboard</Link>
    <div className="bp-header">
      <div>
        <small>Marketing</small>
        <h1 ref={top} tabIndex={-1}>Brand promotions</h1>
      </div>
      <div className="bp-actions">
        {!editor && <Link to="/admin/marketing/partnerships">Partner applications</Link>}
        {!editor && board && <button disabled={busy} className="bp-primary" onClick={() => open()}>+ Create brand promotion</button>}
      </div>
    </div>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {!board && (error ? <button onClick={() => setReload(prev => prev + 1)}>Retry</button> : <p role="status">Loading campaigns…</p>)}
    {board && (editor ?
      <PromotionEditor token={token} initial={editor} campaigns={rows} brands={brands} busy={busy}
        alert={error} close={() => { setEditor(null); setError(""); }}
        save={(id, body) => mutate(id ? "/" + id : "", id ? "PUT" : "POST", body, "Saved as draft. Review the schedule before publishing.")} />
      : <>
        <div className="bp-overview">
          <div>
            <strong>{board.paused ? "All placements paused" : "Campaign delivery enabled"}</strong>
            <p>Schedules run in India time. Display also depends on live product eligibility.</p>
            <small>Views, clicks and click-through rates cover the last {board.measuredDays ?? 90} days.</small>
          </div>
          <dl className="bp-numbers">
            <div><dt>Scheduled</dt><dd>{upcoming.length}</dd></div>
            <div><dt>Views</dt><dd>{total(rows, "impressions") ?? "—"}</dd></div>
            <div><dt>Clicks</dt><dd>{total(rows, "clicks") ?? "—"}</dd></div>
          </dl>
          <button disabled={busy} onClick={() => {
            if (window.confirm(board.paused ? "Restore eligible scheduled placements? Individually paused campaigns stay paused." : "Pause all campaign placements?")) {
              mutate("/settings", "PATCH", { paused: !board.paused }, "Delivery settings updated.");
            }
          }}>{board.paused ? "Resume placements" : "Pause placements"}</button>
        </div>
        {!!upcoming.length && <details className="bp-panel">
          <summary>Upcoming schedule · IST</summary>
          {upcoming.map(row => <p key={row._id}><time dateTime={row.startsAt}>{date(row.startsAt)}</time> · {row.name} · {row.brand}</p>)}
        </details>}
        <div className="bp-tools">
          <input type="search" placeholder="Find a brand or campaign" aria-label="Search promotions"
            value={search} onChange={e => setSearch(e.target.value)} />
          <select aria-label="Filter by campaign status" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="all">All campaigns</option>
            {["active", "scheduled", "draft", "paused", "ended", "expired"].map(status =>
              <option key={status} value={status}>{status[0].toUpperCase() + status.slice(1)}</option>)}
          </select>
          <button disabled={busy} onClick={() => setReload(prev => prev + 1)}>Refresh</button>
        </div>
        {shown.length === 0 && <p className="bp-panel">{rows.length ? "No campaigns match these filters." : "Create your first promotion or choose Promote brand in the importer."}</p>}
        {shown.map(row => <Campaign key={row._id} row={row} paused={board.paused} edit={open} busy={busy} transition={transition} />)}
      </>)}
  </section>;
}
