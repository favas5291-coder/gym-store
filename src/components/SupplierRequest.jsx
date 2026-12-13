import { useEffect, useState } from "react";
import { reviewPrices, saveSupplierCsv } from "../utils/supplierRequest";

export default function SupplierRequest({
  source,
  plan,
  request,
  token,
  locked,
  mrps,
  onPreview,
}) {
  const path = "/supplier-request/" + source.id;
  const [entry, setEntry] = useState(null);
  const [error, setError] = useState("");
  const [working, busy] = useState(true);
  const [confirmed, confirm] = useState(false);
  const [limit, setLimit] = useState(10);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    request(token, path, "GET", null, abort.signal)
      .then((data) => {
        if (!abort.signal.aborted) setEntry(data.request);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!abort.signal.aborted) busy(false);
      });
    return () => abort.abort();
  }, [request, path, token]);
  const run = async (fn) => {
    busy(true);
    setCopied(false);
    setError("");
    confirm(false);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      busy(false);
    }
  };
  const supplier = plan?.supplier || source.brand || source.name;
  const link = entry?.token
    ? window.location.origin + "/supplier/price-request#" + entry.token
    : "";
  const received = entry?.submittedAt;
  const review =
    entry?.answers && plan?.rows ? reviewPrices(entry, plan.rows, mrps) : null;
  const draft = [
    "Hello " + supplier + " team,",
    "Please confirm the current maximum retail price (MRP) in Indian rupees, inclusive of taxes, for the listed products and variants. Please use the manufacturer’s declared MRP and leave unconfirmed values blank.",
    link
      ? "Use this private link to submit one response by " +
        new Date(entry.expires).toLocaleDateString("en-IN") +
        ". Please keep the link within your authorized pricing team.\n" +
        link
      : "Please complete the MRP column in the attached spreadsheet and return it to GymDrobe with the source and effective date. Keep the product and variant IDs unchanged.",
    "Thank you,\nGymDrobe",
  ].join("\n\n");
  const refresh = () =>
    run(async () => {
      const { request: record } = await request(token, path + "?reply=1");
      setEntry((prev) =>
        record &&
        prev?.requestId === record.requestId &&
        !record.submittedAt &&
        !record.changed
          ? { ...record, token: prev.token }
          : record,
      );
    });
  if (!entry && !plan?.mrp?.missing) return null;
  return (
    <details id="supplier-request" style={{ overflowWrap: "anywhere" }}>
      <summary>
        <strong>
          {received
            ? "Review supplier reply"
            : "Request missing information from supplier"}
        </strong>
      </summary>
      {error && <p role="alert">{error}</p>}
      {entry?.changed ? (
        <p>
          The supplier changed. Close the previous request before sharing a new
          one.
        </p>
      ) : received ? (
        <>
          <p>
            Reply received {new Date(received).toLocaleDateString("en-IN")}.
            Available for 30 days after the request was created.
          </p>
          {!review ? (
            <button type="button" disabled={working || !plan} onClick={refresh}>
              Review prices
            </button>
          ) : (
            <>
              <p>
                Submitted by {entry.attestedBy}.{" "}
                {review.previewed > 0 && (
                  <strong role="status">
                    {review.previewed} already in your preview. Review the
                    eligible products above before publishing.{" "}
                  </strong>
                )}
                {review.covered > 0 && (
                  <span>{review.covered} already match the current MRP. </span>
                )}
                {review.skipped > 0 && (
                  <>
                    Skipped {review.skipped} because details changed or a price
                    already exists.
                  </>
                )}
              </p>
              <ul>
                {review.lines.slice(0, limit).map((item) => (
                  <li key={item.key}>
                    {item.name} · {item.option || item.sku} · ₹{item.value}
                  </li>
                ))}
              </ul>
              {review.lines.length > limit && (
                <button type="button" onClick={() => setLimit(limit + 50)}>
                  Show more prices
                </button>
              )}
              {review.lines.length > 0 && (
                <>
                  <label style={{ display: "flex", alignItems: "center" }}>
                    <input
                      style={{ flex: "0 0 20px" }}
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => confirm(e.target.checked)}
                    />
                    I verified these prices and the sender with my supplier.
                  </label>
                  <button
                    type="button"
                    disabled={locked || working || !confirmed}
                    onClick={() => {
                      confirm(false);
                      onPreview(review.text);
                    }}
                  >
                    Preview {review.lines.length} matched{" "}
                    {review.lines.length === 1 ? "price" : "prices"}
                  </button>
                  <p>
                    Review the updated product list before publishing. This
                    preview leaves live prices unchanged.
                  </p>
                </>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <p>
            Share one request for all missing MRPs. The spreadsheet and private
            link include only product details your supplier needs.
          </p>
          <div className="pi-actions">
            <button
              type="button"
              disabled={working}
              onClick={() =>
                run(async () =>
                  saveSupplierCsv(
                    (await request(token, path + "/template")).rows,
                  ),
                )
              }
            >
              Download missing MRP spreadsheet
            </button>
            {!entry ? (
              <button
                type="button"
                disabled={working || locked}
                onClick={() =>
                  run(async () =>
                    setEntry(await request(token, path, "POST", {})),
                  )
                }
              >
                Create private link
              </button>
            ) : (
              <button type="button" disabled={working} onClick={refresh}>
                Check for reply
              </button>
            )}
          </div>
          {entry && (
            <p>
              {entry.count} options requested. Link expires{" "}
              {new Date(entry.expires).toLocaleString("en-IN")}.{" "}
              {link
                ? "Copy it now. For privacy the link is shown only once."
                : "If you lost the link, revoke it before creating a replacement."}
            </p>
          )}
          <label>
            Message for your supplier
            <textarea
              onFocus={(e) => e.target.select()}
              readOnly
              value={draft}
              rows={9}
              style={{ width: "100%", padding: 12, boxSizing: "border-box" }}
            />
          </label>
          <div className="pi-actions" style={{ alignItems: "center" }}>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(draft);
                  setCopied(true);
                } catch {
                  setError(
                    "Select the message above and copy it to your supplier.",
                  );
                }
              }}
            >
              {copied ? "Message copied" : "Copy message"}
            </button>
            {/* Keep private message text out of tracked outbound links. */}
            <button
              type="button"
              onClick={() => {
                window.location.href =
                  "mailto:?subject=" +
                  encodeURIComponent("GymDrobe MRP request") +
                  "&body=" +
                  encodeURIComponent(draft);
              }}
            >
              Review in email app
            </button>
          </div>
          <p>
            {!link && "Attach the downloaded spreadsheet. "}Choose the recipient
            and send only after reviewing. Nothing is sent automatically.
          </p>
        </>
      )}
      <div className="pi-actions">
        {entry && (
          <button
            type="button"
            disabled={working}
            onClick={() =>
              run(async () => {
                if (
                  received &&
                  !window.confirm(
                    "Remove this supplier reply? Save the verified prices first.",
                  )
                )
                  return;
                await request(token, path, "DELETE", {
                  requestId: entry.requestId,
                  closeReply: !!received,
                });
                setEntry(null);
              })
            }
          >
            {received ? "Remove reply" : "Revoke link"}
          </button>
        )}
        {error && (
          <button type="button" disabled={working} onClick={refresh}>
            Refresh request
          </button>
        )}
      </div>
    </details>
  );
}
