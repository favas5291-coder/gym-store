import { useRef, useState } from "react";
import { shelves, readLayout, layoutBody, move } from "../utils/homeMerchandising.js";
import { toIST } from "../utils/brandPromotions.js";
import "./HomeLayout.css";

export default function HomeLayout({ board, busy, mutate }) {
  const [form, setForm] = useState(() => readLayout(board.layout));
  const [screen, setScreen] = useState("mobile");
  const [preview, setPreview] = useState(() => toIST(Date.now()));
  const [error, setError] = useState("");
  const dragging = useRef(null);
  const rows = form[screen];
  const set = values => setForm({ ...form, [screen]: values });
  const patch = (i, changes) => set(rows.map((row, j) => i === j ? { ...row, ...changes } : row));
  const visible = rows.filter(row => row.enabled && (!row.startsAt || row.startsAt <= preview) &&
    (!row.endsAt || preview < row.endsAt));
  function save() {
    try {
      setError("");
      const body = layoutBody(form, board.layoutRevision || 0);
      if (window.confirm("Publish the mobile and desktop collection layouts?")) {
        mutate("/layout", "PATCH", body, "Homepage layouts saved.");
      }
    } catch (err) { setError(err.message); }
  }
  return <details className="bp-panel gd-layout">
    <summary>Homepage builder · Arrange collections</summary>
    <p>Drag cards or use the arrows. Your changes remain here until you publish both layouts.</p>
    <div className="gd-style-controls">
      <label>Campaign ribbon
        <input maxLength={42} value={form.style.ribbon} onChange={e =>
          setForm({ ...form, style: { ...form.style, ribbon: e.target.value } })} />
      </label>
      <label>Colour theme
        <select value={form.style.palette} onChange={e =>
          setForm({ ...form, style: { ...form.style, palette: e.target.value } })}>
          <option value="peach">Peach</option><option value="mint">Mint</option>
          <option value="berry">Berry</option><option value="night">Midnight</option>
        </select>
      </label>
      <label className="gd-layout-enabled"><input type="checkbox" checked={form.style.rotate}
        onChange={e => setForm({ ...form, style: { ...form.style, rotate: e.target.checked } })} />
        Rotate campaigns</label>
      {board.layouts?.length > 1 && <label>Restore a layout into the editor
        <select value="" onChange={e => {
          const record = board.layouts.find(entry => String(entry.revision) === e.target.value);
          if (record && window.confirm("Replace the unsaved preview with this version?")) setForm(readLayout(record.layout));
        }}>
          <option value="">Select a published version</option>
          {[...board.layouts].reverse().map(entry => <option key={entry.revision} value={entry.revision}>
            Version {entry.revision} · {toIST(entry.at).replace("T"," ")} IST
          </option>)}
        </select>
      </label>}
    </div>
    <div className="bp-actions">
      {["mobile", "desktop"].map(key =>
        <button type="button" key={key} aria-pressed={screen === key} onClick={() => setScreen(key)}>
          {key === "mobile" ? "Mobile layout" : "Desktop layout"}</button>)}
      <button type="button" onClick={() => set(readLayout(null)[screen])}>Restore defaults</button>
    </div>
    <div className="gd-layout-columns">
      <div>
        {rows.map((row, i) => <div key={row.id} className="gd-layout-shelf"
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault();
            if (dragging.current != null) set(move(rows, dragging.current, i));
            dragging.current = null;
          }}>
          <div className="gd-layout-name">
            <strong draggable onDragStart={event => {
              event.dataTransfer.setData("text/plain", row.id);
              dragging.current = i;
            }} onDragEnd={() => { dragging.current = null; }}>
              <span aria-hidden>⠿ </span>{shelves[row.id]}
            </strong>
            <button aria-label={"Move up " + shelves[row.id]} disabled={!i}
              onClick={() => set(move(rows, i, i - 1))}>↑</button>
            <button aria-label={"Move down " + shelves[row.id]} disabled={i === rows.length - 1}
              onClick={() => set(move(rows, i, i + 1))}>↓</button>
          </div>
          {row.id === "featured" ? <small>Always available for product loading and retry.</small> : <>
            <label className="gd-layout-enabled"><input type="checkbox" checked={row.enabled}
              onChange={e => patch(i, { enabled: e.target.checked })} /> Show section</label>
            <details>
              <summary>{row.startsAt || row.endsAt ? "Edit schedule" : "Set schedule"} · IST</summary>
              {["startsAt", "endsAt"].map(key => <label key={key}>
                {key === "startsAt" ? "Show from" : "Hide from"}
                <input type="datetime-local" value={row[key]} onChange={e => patch(i, { [key]: e.target.value })}/>
              </label>)}
            </details>
          </>}
        </div>)}
      </div>
      <aside>
        <label>Preview order at (IST)<input type="datetime-local" value={preview}
          onChange={event => setPreview(event.target.value)} /></label>
        <div className={"gd-layout-preview " + screen}>
          <span>Departments</span>
          <div className="gd-ribbon" data-palette={form.style.palette}>{form.style.ribbon}</div>
          <span>Eligible campaigns</span>
          {visible.map(row => <strong key={row.id}>{shelves[row.id]}</strong>)}
          <span>Shopping support</span>
        </div>
        <p>Only collections with available products appear. The department header, promotions area and support stay in place.</p>
      </aside>
    </div>
    {error && <p role="alert">{error}</p>}
    <button type="button" className="bp-primary" disabled={busy} onClick={save}>Publish homepage layouts</button>
  </details>;
}
