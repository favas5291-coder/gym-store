import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { requestPartnerApplication } from "../services/adminApi.js";
import "./PromotionPartners.css";

const terms = ["Discuss terms", "Fixed fee", "Per click", "Per 1,000 impressions", "Per sale", "Custom agreement"];
const programmeName = { brand: "Brand advertising", creator: "Creator programme" };
function Application({ programme, application, save, busy }) {
  const brand = programme === "brand";
  const report = application?.report;
  return <article className="gd-partner-panel">
    <p className="gd-partner-tag">{programmeName[programme]}</p>
    <h2>{brand ? "Promote your brand" : "Share your training expertise"}</h2>
    {application && <p role="status">Application status · <strong>{application.stage}</strong></p>}
    {application?.reply && <blockquote>{application.reply}</blockquote>}
    {report && <section className="gd-partner-insights">
      <h3>Your campaign</h3>
      <p>From {new Date(report.since).toLocaleDateString("en-IN")} · Up to 90 days</p>
      <p><strong>{report.impressions}</strong> impressions · <strong>{report.clicks}</strong> clicks</p>
      {report.liveId && <Link to={"/promotions/" + report.liveId}>Open your collection →</Link>}
    </section>}
    {(!application || application.stage === "revision") && <form onSubmit={event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      save({ ...values, accepted: values.accepted === "on", programme, revision: application?.revision });
    }}>
      <p>{brand ? "Propose a sponsored collection for your fitness brand." :
        "Tell us about your sport, community and collaboration idea."}</p>
      <label>{brand ? "Official brand name" : "Creator name"}
        <input required name="displayName" defaultValue={application?.displayName} maxLength={100} />
      </label>
      <label>{brand ? "Brand website" : "Public creator profile"}
        <input required type="url" name="website" defaultValue={application?.website}
          maxLength={600} placeholder="https://" />
      </label>
      <label>{brand ? "Product category" : "Fitness specialisation"}
        <input required name="category" defaultValue={application?.category} maxLength={100} />
      </label>
      <label>Proposal
        <textarea required name="objective" defaultValue={application?.objective} maxLength={500}
          rows={4} placeholder="What would you like to promote and who is it for?" />
      </label>
      <label>Public product or portfolio link (optional)
        <input name="productLink" type="url" defaultValue={application?.productLink} maxLength={600} placeholder="https://" />
      </label>
      <small>Use public HTTPS links without tracking parameters. Leave customer and financial details out.</small>
      <label>Preferred terms
        <select name="pricing" defaultValue={application?.pricing || terms[0]}>
          {terms.map(term => <option key={term}>{term}</option>)}
        </select>
      </label>
      {brand && <label>Proposed budget in INR (optional)
        <input name="budget" inputMode="numeric" pattern="[1-9][0-9]{0,8}" defaultValue={application?.budget} />
      </label>}
      <label className="gd-partner-permission">
        <input type="checkbox" required name="accepted" />
        I have permission to submit this proposal and share these links with GymDrobe for review.
      </label>
      <button type="submit" disabled={busy}>{application ? "Resubmit for review" : "Submit for review"}</button>
    </form>}
  </article>;
}

export default function PromotionPartners() {
  const { token } = useAuth();
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setRows(null);
    setMessage("");
    requestPartnerApplication(token, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setRows(data.applications); })
      .catch(err => { if (!controller.signal.aborted) setMessage(err.message); });
    return () => controller.abort();
  }, [token, reload]);

  async function save(body) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const data = await requestPartnerApplication(token, { method: "POST", body });
      setRows(items => [...items.filter(row => row.programme !== body.programme), data.application]);
      setMessage("Submitted. Check this page for the review decision.");
    } catch (err) { setMessage(err.message); }
    finally { setBusy(false); }
  }

  return <div className="gd-partner">
    <Link to="/account">← Account</Link>
    <h1>Partner with GymDrobe</h1>
    <p>Choose a programme and submit your idea. Review is free. Commercial terms require a separate agreement.</p>
    {message && <p role="status">{message} <button disabled={busy} onClick={() => setReload(n => n + 1)}>Refresh</button></p>}
    {!rows && !message && <p role="status">Checking your applications…</p>}
    {rows && <div className="gd-partner-grid">
      {Object.keys(programmeName).map(programme => <Application key={programme} programme={programme}
        application={rows.find(row => row.programme === programme)} busy={busy} save={save}/>)}
    </div>}
  </div>;
}
