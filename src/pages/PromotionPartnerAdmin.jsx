import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { requestPromotions } from "../services/adminApi.js";
import "./PromotionPartners.css";

function Review({ row, campaigns, busy, review }) {
  const [stage, setStage] = useState(row.stage === "submitted" ? "" : row.stage);
  const eligible = campaigns.filter(c => c.sponsored && ["active", "scheduled"].includes(c.status) &&
    (row.programme === "creator" || row.displayName.toLowerCase() === c.brand.toLowerCase()));
  return <article className="gd-partner-panel">
    <p className="gd-partner-tag">{row.programme} · {row.stage}</p>
    <h2>{row.displayName}</h2>
    <p>{row.category} · {row.pricing}{row.budget && " · Proposed ₹" + row.budget}</p>
    <p>{row.objective}</p>
    <p>Applicant account · {row.owner}</p>
    {[row.website, row.productLink].filter(Boolean).map((url, i) => <p key={i}>
      <a href={url} target="_blank" rel="noopener noreferrer nofollow">{url} ↗</a>
    </p>)}
    <form onSubmit={event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      review(row, { ...values, revision: row.revision });
    }}>
      <label>Review decision
        <select required name="stage" value={stage} onChange={event => setStage(event.target.value)}>
          <option value="">Select a decision</option>
          <option value="revision">Request changes</option>
          <option value="approved">Approve application</option>
          <option value="rejected">Decline application</option>
        </select>
      </label>
      {stage === "approved" && <>
        <label>Share campaign results
          <select name="campaignId" defaultValue={eligible.some(c => c._id === row.campaignId) ? row.campaignId : ""}>
            <option value="">No shared campaign</option>
            {eligible.map(c => <option key={c._id} value={c._id}>{c.brand} · {c.name}</option>)}
          </select>
        </label>
        <small>Assign a sponsored campaign only after confirming this applicant’s identity and rights.
          Sharing ends when its version changes. Reapprove to share again.</small>
      </>}
      <label>Message visible to applicant
        <textarea rows={3} name="reply" required={stage !== "approved"} maxLength={350}
          defaultValue={row.reply} />
      </label>
      <label className="gd-partner-permission">
        <input type="checkbox" required />
        I have checked the applicant, decision and any campaign assignment.
      </label>
      <button disabled={busy} type="submit">Save decision</button>
    </form>
  </article>;
}

export default function PromotionPartnerAdmin() {
  const { token, user } = useAuth();
  const [rows, setRows] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState("");
  const admin = user?.role === "admin";
  useEffect(() => {
    if (!admin) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setRows(null);
    setMessage("");
    Promise.all([requestPromotions(token, "/partners", options), requestPromotions(token, "", options)])
      .then(([partners, promotions]) => {
        if (!controller.signal.aborted) {
          setRows(partners.applications);
          setCampaigns(promotions.campaigns);
        }
      }).catch(err => { if (!controller.signal.aborted) setMessage(err.message); });
    return () => controller.abort();
  }, [token, admin, reload]);

  async function review(row, body) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await requestPromotions(token, "/partners/" + row._id, { method: "PATCH", body });
      setRows(list => list.map(item => item._id === row._id ? result.application : item));
      setMessage("Decision saved for " + row.displayName + ".");
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  if (!admin) return <p>Administrator access required.</p>;
  const displayed = rows?.filter(row => !filter || row.stage === filter);
  return <div className="gd-partner">
    <Link to="/admin/marketing/brand-promotions">← Brand promotions</Link>
    <h1>Partner applications</h1>
    <p>Review proposals here. Approval shares your decision inside the applicant’s account.
      Publishing, agreements and payments remain separate.</p>
    <div className="gd-partner-controls">
      <select aria-label="Application status" value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="">All decisions</option>
        {["submitted", "revision", "approved", "rejected"].map(value => <option key={value}>{value}</option>)}
      </select>
      <button disabled={busy} onClick={() => setReload(n => n + 1)}>Refresh</button>
    </div>
    {message && <p role="status">{message}</p>}
    {!rows && !message && <p>Loading applications…</p>}
    {displayed?.length === 0 && <p>No matching applications.</p>}
    <div className="gd-partner-grid">{displayed?.map(row => <Review key={row._id + ":" + row.revision}
      row={row} campaigns={campaigns} busy={busy} review={review}/>)}</div>
  </div>;
}
