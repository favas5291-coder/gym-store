import { count } from "../utils/salesReadiness";
import { useState, useRef } from "react";
const options = {
  auto: "Automatic detection",
  feed: "Supplier feed or Google Sheet",
  compare: "Supplier-confirmed Shopify compare-at prices",
  exempt: "Documented product exemption",
};
const day = (t) =>
  new Date(t).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
export default function MrpAutomation({ source, plan, locked, verify, go, showActivation }) {
  const saved = source.mrpAutomation;
  const [chosen, choose] = useState("");
  const mode =
    chosen ||
    (saved.mode === "auto" && plan?.mrp?.missing ? "feed" : saved.mode);
  const [scope, limit] = useState(saved.scope || "all");
  const [query, search] = useState("");
  const [ids, pick] = useState(new Set(saved.ids || []));
  const [sheet, google] = useState(false);
  const [accepted, accept] = useState(false);
  const section = useRef(null);
  const list = plan?.mrp;
  const feed = mode === "feed";
  const items =
    scope === "all"
      ? []
      : (plan?.rows || [])
          .flatMap((r) =>
            scope === "products"
              ? [r]
              : r.variants
                  .filter((v) => v.key !== "v_undefined")
                  .map((v) => ({
                    key: v.key,
                    name: [r.name, v.option, v.sku].filter(Boolean).join(" · "),
                  })),
          )
          .filter((r) =>
            r.name.toLowerCase().includes(query.trim().toLowerCase()),
          );
  function reset(value) {
    limit(value);
    pick(new Set());
    search("");
    accept(false);
  }
  function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    verify(
      mode === "auto"
        ? { mode }
        : {
            mode,
            scope,
            ids: [...ids],
            ...values,
            confirm: accepted,
            until: values.until + "T18:29:59.999Z",
          },
      () => {
        section.current.open = false;
        accept(false);
        go("mrp");
      },
    );
  }
  const phase = source.mrpDraftStatus;
  return (
    <div id="mrp" className="mrp-panel">
      <div className="pub-heading">
        <h3>MRP verification</h3>
        <span>
          {saved.expired ? "Approval expired" : phase ? "Settings preview" : "Automatic"}
        </span>
      </div>
      {list?.variants > 0 ? (
        <div aria-live="polite">
          <div className="mrp-stats">
            <div><b>{count(list.verified)}</b>Products fully verified</div>
            <div><b>{count(list.missing)}</b>Products missing MRP</div>
            <div><b>{count(list.priced)}</b>Products priced</div>
          </div>
          <small>
            Preview · {count(list.verifiedVariants)} of {count(list.variants)} options with verified MRP
            {" · "}{count(list.missingVariants)} missing MRP
          </small>
          <small>On the store · {count(list.shoppableVariants)} shoppable {list.shoppableVariants === 1 ? "option" : "options"}</small>
        </div>
      ) : <small>{locked ? "Preview pending" : "Not checked"}</small>}
      <small>
        {options[saved.mode]}
        {saved.host ? " · " + saved.host : ""}
        {saved.until ? " · valid through " + day(saved.until) : ""}
      </small>
      {phase === "complete" && (
        <p>Check complete. Confirm the proposed settings when publishing. This preview leaves ordering unchanged.</p>
      )}
      {["partial", "failed"].includes(phase) && (
        <p role="alert">
          The preview is incomplete. Check the reported stage under catalogue verification.
          Live settings are unchanged.
        </p>
      )}
      {saved.expired && (
        <p role="alert">Renew the supplier approval before verifying again.</p>
      )}
      <button
        className="mrp-scan"
        type="button"
        onClick={() => go("verification")}
      >
        Go to catalogue verification ↑
      </button>
      <small>
        Preview only. This checks the whole brand without changing live prices or activating products.
      </small>
      {showActivation && (
        <button type="button" className="pub-live-link" onClick={() => go("live-verification")}>
          Go to live verification for approved listings ↑
        </button>
      )}
      <details id="mrp-setup" ref={section}>
        <summary>Set up an MRP source for the whole brand</summary>
        {saved.evidence && (
          <p>
            Saved approval · {saved.evidence} · {day(saved.confirmedAt)} ·{" "}
            {saved.scope === "all"
              ? "entire brand"
              : saved.ids.length + " " + saved.scope}
          </p>
        )}
        <form onSubmit={submit} autoComplete="off">
          <label>
            MRP source
            <select
              aria-label="MRP source"
              value={mode}
              onChange={(e) => {
                choose(e.target.value);
                reset(e.target.value === "exempt" ? "products" : "all");
                google(false);
              }}
            >
              {Object.entries(options)
                .filter(
                  ([key]) =>
                    key !== "compare" || source.platform?.startsWith("shopify"),
                )
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          {mode === "auto" && (
            <p>
              Use explicit maximum retail prices in the brand catalogue. A
              crossed-out price alone cannot verify MRP.
            </p>
          )}
          {mode === "compare" && (
            <p>
              Only use this with written supplier confirmation that the
              compare-at amount is the actual MRP.{" "}
              {list &&
                list.compared +
                  " products have a compare-at value for every option."}{" "}
              Missing prices still need a supplier list.
            </p>
          )}
          {feed && (
            <>
              <label>
                Supplier price list URL
                <input
                  required
                  type="url"
                  name="url"
                  pattern="https://.*"
                  placeholder="https://…"
                  onChange={(e) =>
                    google(
                      /^https:\/\/docs\.google\.com\//i.test(e.target.value),
                    )
                  }
                />
              </label>
              {sheet ? (
                <>
                  {source.sheetsAccount ? (
                    <p>
                      Share the sheet as Viewer with {source.sheetsAccount}.
                    </p>
                  ) : (
                    <p role="alert">
                      Google Sheets access needs a service account. Use a
                      supplier link or upload below in the meantime.
                    </p>
                  )}
                  <label>
                    Sheet tab (optional)
                    <input name="tab" maxLength={80} />
                  </label>
                </>
              ) : (
                <label>
                  Authorization header (optional)
                  <input
                    name="authorization"
                    type="password"
                    autoComplete="new-password"
                    maxLength={4000}
                  />
                </label>
              )}
              <small>
                Connect a direct CSV, JSON or XML export, or a Google Sheet.
                Include MRP in rupees and a variant ID, SKU, barcode or product
                URL. Use a product-only row only when the official MRP covers every option. The list refreshes
                with each scheduled sync.
              </small>
            </>
          )}
          {mode !== "auto" && (
            <>
              {mode !== "exempt" && (
                <label>
                  Applies to
                  <select value={scope} onChange={(e) => reset(e.target.value)}>
                    <option value="all">All current and future products</option>
                    <option value="products">
                      Selected products and all their options
                    </option>
                    <option value="variants">Selected variants only</option>
                  </select>
                </label>
              )}
              {scope !== "all" && (
                <>
                  <label>
                    Find {scope} · {ids.size} selected
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                  </label>
                  <div className="mrp-choices">
                    {items.slice(0, 100).map((item) => {
                      const id = item.key.slice(2);
                      return (
                        <label className="pub-check" key={item.key}>
                          <input
                            type="checkbox"
                            checked={ids.has(id)}
                            onChange={(e) => {
                              const next = new Set(ids);
                              if (e.target.checked) next.add(id);
                              else next.delete(id);
                              pick(next);
                              accept(false);
                            }}
                          />
                          {item.name}
                        </label>
                      );
                    })}
                    {items.length > 100 && (
                      <small>
                        Search to narrow these {items.length} matches.
                      </small>
                    )}
                  </div>
                </>
              )}
              <label>
                {mode === "exempt"
                  ? "Applicable exemption and document reference"
                  : "Supplier approval or price list reference"}
                <input
                  name="evidence"
                  required
                  minLength={8}
                  maxLength={500}
                  placeholder="Document name, date or reference"
                />
              </label>
              <small>
                Use a reference you can check later. Keep credentials out of
                this field.
              </small>
              <label>
                Valid through (India time)
                <input type="date" name="until" required />
              </label>
              <label className="pub-check">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(e) => accept(e.target.checked)}
                  required
                />
                {mode === "exempt"
                  ? "I verified that the documented rule exempts these products from the MRP requirement."
                  : mode === "compare"
                    ? "The supplier confirms these compare-at values are MRPs for the selected scope."
                    : "The supplier confirms these MRPs and the product or variant coverage."}
              </label>
            </>
          )}
          <button
            type="submit"
            disabled={
              locked ||
              (scope !== "all" && !ids.size) ||
              (feed && sheet && !source.sheetsAccount)
            }
          >
            Save &amp; Verify All Products
          </button>
        </form>
        <button className="mrp-upload" onClick={() => go("prices")}>
          Upload a CSV or Excel file instead
        </button>
      </details>
    </div>
  );
}
