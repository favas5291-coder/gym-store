import { useState } from "react";

function download(rows) {
  const quote = (value) =>
    '"' +
    String(value ?? "")
      .replace(/^([\s]*[=+@-])/, "'$1")
      .replaceAll('"', '""') +
    '"';
  const data = [
    [
      "Product ID",
      "Variant ID",
      "Name",
      "SKU",
      "Option",
      "Source INR",
      "MRP",
      "Proposed INR",
      "Issues",
    ],
    ...rows.flatMap((r) =>
      r.variants.map((v) => [
        r.key,
        v.key,
        r.name,
        v.sku,
        v.option,
        v.source,
        v.mrp,
        v.price,
        r.issues.join(" | "),
      ]),
    ),
  ];
  const url = URL.createObjectURL(
    new Blob([data.map((row) => row.map(quote).join(",")).join("\r\n")], {
      type: "text/csv",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "catalogue-review.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export default function ImportRepair({
  source,
  request,
  token,
  refresh,
  busy,
  run,
}) {
  const [plan, preview] = useState(null),
    [q, search] = useState(""),
    [filter, select] = useState(""),
    [limit, more] = useState(12),
    [message, notice] = useState("");
  const [form, set] = useState({
    source: source.id,
    smart99: !source.repairEnabled || source.priceMode === "smart99",
    dispatchConfirmed: !!source.dispatchConfirmed,
    statusSales: !!source.statusSales,
    mrps: "",
  });
  const change = (k, v) => {
    set({ ...form, [k]: v });
    preview(null);
    notice("");
  };
  const rows =
    plan?.rows.filter(
      (r) =>
        (!filter ||
          (filter === "eligible"
            ? !r.issues.length
            : r.issues.includes(filter))) &&
        [r.name, r.key, ...r.variants.map((v) => v.sku)]
          .join(" ")
          .toLowerCase()
          .includes(q.trim().toLowerCase()),
    ) || [];
  const check = () =>
    run(async () => {
      preview(null);
      notice("");
      select("");
      search("");
      preview(await request(token, "/repair/preview", "POST", form));
    });
  return (
    <section className="pi-repair">
      <h3>Publication review</h3>
      <p>
        Check missing details across the brand. Previewing makes no changes.
      </p>
      <div className="pi-toggles">
        {[
          ["smart99", "Use Smart ₹99 pricing and verified offers"],
          ["dispatchConfirmed", "Supplier confirms direct dispatch"],
          ...(source.platform === "shopify"
            ? [
                [
                  "statusSales",
                  "Supplier guarantees one unit per available variant when counts are hidden",
                ],
              ]
            : []),
        ].map(([k, label]) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={form[k]}
              disabled={busy}
              onChange={(e) => change(k, e.target.checked)}
            />
            {label}
          </label>
        ))}
      </div>
      <details>
        <summary>Enter supplier-verified MRPs in bulk</summary>
        <label>
          One key and rupee amount per line. Use p_ for products or v_ for
          variants from the export. Never use a crossed-out price as proof.
          <textarea
            disabled={busy}
            placeholder="p_12345,2199"
            value={form.mrps}
            onChange={(e) => change("mrps", e.target.value)}
          />
        </label>
      </details>
      <button disabled={busy} onClick={check}>
        Automatically fix import issues · Preview
      </button>
      {message && <p role="status">{message}</p>}
      {plan && (
        <>
          <h3>
            {plan.eligible} of {plan.rows.length} ready for validation
          </h3>
          <p>
            {plan.supplier} ·{" "}
            {plan.ready
              ? "Verified for dispatch"
              : "Check supplier verification and dispatch"}{" "}
            · Final checks run against the latest feed.
          </p>
          {Object.entries(plan.reasons).map(([issue, n]) => (
            <p key={issue}>
              {n} · {issue}
            </p>
          ))}
          <div className="pi-fields">
            <label>
              Search products
              <input
                type="search"
                placeholder="Name, ID or SKU"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <label>
              Review reason
              <select value={filter} onChange={(e) => select(e.target.value)}>
                <option value="">All products</option>
                <option value="eligible">Ready for validation</option>
                {Object.keys(plan.reasons).map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </label>
          </div>
          <button onClick={() => download(rows)}>
            Export {rows.length} products
          </button>
          {rows.slice(0, limit).map((r) => (
            <article key={r.key}>
              {r.image && (
                <img
                  width="56"
                  height="70"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  alt=""
                  src={r.image}
                />
              )}
              <strong>{r.name}</strong>
              <br />
              {[
                r.category,
                r.gender,
                r.stock === "partial" ? "Some options sold out" : r.stock,
                r.variants.length + " variants",
              ]
                .filter(Boolean)
                .join(" · ")}
              <p>
                {r.current != null ? "Current ₹" + r.current + " · " : ""}
                {r.price != null
                  ? "Proposed from ₹" + r.price
                  : "Price requires verification"}
              </p>
              <p>{r.issues.join(" · ") || "Ready for validation"}</p>
              <details>
                <summary>Source and options</summary>
                {r.url?.startsWith("https://") && (
                  <a href={r.url} target="_blank" rel="noreferrer">
                    View original
                  </a>
                )}{" "}
                · {r.key}
                {r.previous && <p>Last scan · {r.previous}</p>}
                {r.variants.map((v, i) => (
                  <p key={i}>
                    {v.option} · {v.sku} · {v.key} ·{" "}
                    {v.price ? "₹" + v.price : "Review"}
                  </p>
                ))}
              </details>
            </article>
          ))}
          {limit < rows.length && (
            <button onClick={() => more(limit + 24)}>Show more</button>
          )}
          <p>
            Confirm to enable stock and price sync, new imports and automatic
            publication for this entire brand, including future eligible
            products.{" "}
            {form.smart99
              ? "Smart ₹99 replaces the current pricing rule."
              : "Current pricing rules stay in place."}{" "}
            Protected overrides stay in place.
          </p>
          <button
            disabled={busy || source.paused}
            onClick={() =>
              run(async () => {
                await request(token, "/repair/apply", "POST", {
                  ...form,
                  confirm: true,
                  token: plan.token,
                });
                preview(null);
                notice(
                  "Rescan scheduled. Check the latest job for publication results.",
                );
                await refresh();
              })
            }
          >
            Confirm and rescan entire brand
          </button>
        </>
      )}
    </section>
  );
}
