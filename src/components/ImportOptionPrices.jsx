import { useState } from "react";
import { count, stamp } from "../utils/salesReadiness.js";
import { amount, initialOption, optionId, previewPrice } from "../utils/importPricing.js";

function optionLabel(v, index) {
  return [v.option, v.sku || optionId(v)].filter(Boolean).join(" · ") || "Option " + (index + 1);
}

function stock(v) {
  if (v.availability === false) return "Sold out at brand";
  if (v.availability !== true) return "Stock unconfirmed";
  return Number.isSafeInteger(v.quantity) && v.quantity > 0 ?
    count(v.quantity) + " in stock at brand" : "In stock at brand";
}

export default function ImportOptionPrices({ row, query }) {
  const { variants } = row;
  const { index, range } = initialOption(variants, query);
  const [choice, choose] = useState(null);
  // Do not silently swap a chosen SKU on a preview refresh or reuse it for a new search.
  const selected = choice && choice.query === query && choice.key === variants[choice.index]?.key ? choice.index : index;
  const v = variants[selected];
  if (!v) return <small>No options to verify.</small>;
  const view = previewPrice(v);
  const verified = row.verifiedVariants;
  const missing = row.missingVariants;
  const reasons = [...new Set(v.blockers || [])];
  const issues = row.issues.filter(reason => !reasons.includes(reason) &&
    !(reason === "Supply verified MRP" && reasons.includes("Verified MRP needed")));
  const exact = v.evidenceURL?.startsWith("https://");
  const url = exact ? v.evidenceURL : row.url;
  const live = v.shoppable === true ? "Shoppable" : v.shoppable === false ? "Ordering paused" : "Ordering unconfirmed";
  return (
    <div className="pub-option-prices">
      <small>{count(variants.length)} {variants.length === 1 ? "option" : "options"}{range && " · " + range}</small>
      <small>{count(verified)} verified · {count(missing)} missing MRP · {count(row.shoppableVariants)} shoppable</small>
      {variants.length > 1 ?
        <select aria-label={"Option for " + row.name} value={selected}
          onChange={event => {
            const index = Number(event.target.value);
            choose({ query, index, key: variants[index].key });
          }}>
          {variants.map((o, i) => <option value={i} key={i}>{optionLabel(o, i)}</option>)}
        </select> : <strong>{optionLabel(v, selected)}</strong>}
      <div aria-live="polite" aria-atomic="true">
        <dl>
          <div><dt>Source price</dt><dd>{view.source}</dd></div>
          <div><dt>GymDrobe quote</dt><dd>{view.quote}</dd></div>
          <div><dt>Brand compare-at</dt><dd>{view.basis === "Brand compare-at" ? view.comparison : amount(v.compareAt)}</dd></div>
          {view.basis === "Brand regular price" && <div><dt>{view.basis}</dt><dd>{view.comparison}</dd></div>}
          <div><dt>India MRP</dt><dd>{view.mrp}{view.verified && " · Verified"}</dd></div>
        </dl>
        {view.percent != null && <small>Quote is {view.percent}% below {view.basis === "Verified MRP" ?
          "verified MRP" : view.basis === "Brand compare-at" ? "the brand’s compare-at price" : "the brand’s regular price"}.</small>}
        {v.current != null && <small>Current store price · {amount(v.current)}</small>}
        <div className="pub-order-status" data-ready={v.shoppable === true}>
          <strong>{live}</strong> · {stock(v)}
          {reasons.map(reason => <div key={reason}>{reason}</div>)}
        </div>
      </div>
      <details>
        <summary>Identity and evidence</summary>
        <small>Variant ID · {optionId(v) || "Unknown"}</small>
        <small>SKU · {v.sku || "Unknown"}</small>
        <small>Last MRP check · {stamp(v.lastCheckedAt)}</small>
        {v.mrpMethod && <small>MRP source · {v.mrpMethod}</small>}
        {(v.evidenceAt || view.verified) && <small>Evidence dated · {stamp(v.evidenceAt)}</small>}
        {v.evidenceUntil && <small>Valid until · {stamp(v.evidenceUntil)}</small>}
        {url?.startsWith("https://") && <a href={url} target="_blank" rel="noreferrer">
          {exact ? "View original option" : "View original product"}
        </a>}
      </details>
      {issues.length > 0 && <small>Publication checks · {issues.join(" · ")}</small>}
    </div>
  );
}
