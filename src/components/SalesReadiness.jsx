import { count, evidence, nextStep, stamp } from "../utils/salesReadiness.js";

function Measures({ rows }) {
  return (
    <dl>
      {rows.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{count(value)}</dd></div>
      ))}
    </dl>
  );
}

export default function SalesReadiness({ report, task, draft, paused, reviewReply, previewPending }) {
  if (!report) return null;
  const coverage = evidence(report);
  const pages = report.pageOutcomes;
  const history = report.recovered;
  const next = nextStep(report, task, {paused, reviewReply, previewPending});
  const issues = Array.isArray(report.reasons)
    ? report.reasons.filter(row => typeof row?.label === "string" && row.label.trim()) : [];
  return (
    <section className="pub-readiness" aria-labelledby="sales-readiness-heading">
      <div className="pub-ready-head">
        <h3 id="sales-readiness-heading">Sales readiness</h3>
        <small>Live snapshot · {stamp(report.asOf)}</small>
      </div>
      <p><strong>Official MRPs</strong> · {coverage.title}</p>
      {coverage.showBar && (
        <progress aria-label="Variants with verified MRPs under current rules"
          max={report.totalVariants} value={report.verifiedVariants} />
      )}
      <small>{coverage.missing}</small>
      <p><strong>Shoppable variants</strong> · {count(report.shoppableVariants)}</p>
      {draft && <p className="pub-ready-draft">Preview changes are separate. These figures use the approved settings.</p>}
      {next && <p className="pub-ready-next"><strong>Next step</strong> · {next}</p>}
      <details>
        <summary>Ordering restrictions and recovery</summary>
        <div className="pub-ready-sections">
          <div>
            <h4>Current product status</h4>
            <Measures rows={[
              ["Visible", report.visible], ["Shoppable", report.shoppable],
              ["Sold out on GymDrobe", report.soldOut], ["Orders paused", report.paused],
              ["Stock reported, orders paused", report.inStockRestricted],
            ]} />
            {issues.length > 0 && <>
              <h4>Reasons for restrictions</h4>
              <small>A product may have several restrictions.</small>
              <Measures rows={issues.map(row => [row.label, row.count])} />
            </>}
          </div>
          <div>
            <h4>Official product pages</h4>
            <Measures rows={[
              ["MRP evidence found", pages?.evidence], ["No explicit MRP", pages?.missing],
              ["Conflicting evidence", pages?.conflict], ["Check failed", pages?.failed],
              ["Unknown outcome", pages?.unrecorded],
            ]} />
            <small>Unknown means no result was recorded. Ordering requires the applicable checks to pass.</small>
          </div>
          <div>
            <h4>Products restored for sale</h4>
            <small>Current calendar periods in India</small>
            <Measures rows={[
              ["Today", history?.today], ["This week", history?.week], ["This month", history?.month],
            ]} />
            <h4>Automatic release</h4>
            <p>{report.autoRelease === true ? "Enabled for eligible products" :
              report.autoRelease === false ? "Off" : "Unknown"}</p>
            <small>Next check · {stamp(report.nextCheck)}</small>
          </div>
        </div>
      </details>
    </section>
  );
}
