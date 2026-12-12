import { useState } from "react";
import { priceMethods, suggestedPrice, rupees } from "../utils/smartPrice";
export function PriceBreakdown({ value, rule }) {
  const q = suggestedPrice(value, rule);
  return q ? (
    <p aria-live="polite">
      {rupees(q.original)} + {rupees(q.base)} markup + {rupees(q.extra)}{" "}
      rounding = <strong>{rupees(q.total)}</strong>
    </p>
  ) : null;
}
export default function PriceRule({ form, set }) {
  const [sample, change] = useState("500");
  return (
    <>
      <label>
        Pricing method
        <select
          value={form.priceMode}
          onChange={(e) => set("priceMode", e.target.value)}
        >
          {Object.entries(priceMethods).map(([key, text]) => (
            <option value={key} key={key}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <label>
        Calculate markup on
        <select
          value={form.pricingBasis || "retail"}
          onChange={(e) => set("pricingBasis", e.target.value)}
        >
          <option value="retail">Public retail price</option>
          <option value="supplierCost">Agreed supplier cost</option>
        </select>
      </label>
      {form.priceMode === "percentage" && (
        <>
          <label>
            Markup (%)
            <input
              required
              type="number"
              min="0"
              max="1000"
              step=".01"
              value={form.markup}
              onChange={(e) => set("markup", e.target.value)}
            />
          </label>
          <label>
            Round selling prices
            <select
              value={form.rounding}
              onChange={(e) => set("rounding", e.target.value)}
            >
              <option value="paise">Nearest paise</option>
              <option value="rupee">Nearest rupee</option>
            </select>
          </label>
        </>
      )}
      {form.priceMode === "fixed" && (
        <label>
          Fixed markup (₹)
          <input
            required
            type="number"
            min="0"
            step=".01"
            value={form.fixedAmount}
            onChange={(e) => set("fixedAmount", e.target.value)}
          />
        </label>
      )}
      {form.priceMode === "manual" ? (
        <p>
          New listings require an individual price override before publication.
        </p>
      ) : (
        <div>
          <label>
            Example amount (₹)
            <input
              type="number"
              step=".01"
              min="0.01"
              value={sample}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <PriceBreakdown value={sample} rule={form} />
        </div>
      )}
    </>
  );
}
