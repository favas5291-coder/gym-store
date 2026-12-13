import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  refreshedRequest,
  requestStatus,
  reviewPrices,
  saveSupplierCsv,
} from "../utils/supplierRequest";

function PriceList({ items }) {
  const [limit, more] = useState(8);
  return (
    <>
      <ul>
        {items.slice(0, limit).map((item) => (
          <li key={item.key}>
            {item.name} · {item.option || item.sku} · ₹{item.value}
            {item.prior != null && <strong> · Kept ₹{item.prior}</strong>}
          </li>
        ))}
      </ul>
      {items.length > limit && (
        <button
          type="button"
          className="pub-secondary"
          onClick={() => more(limit + 50)}
        >
          Show more prices
        </button>
      )}
    </>
  );
}

function SupplierMessage({ supplier, link, expires }) {
  const [copyResult, report] = useState("");
  const message = [
    "Hello " + supplier + " team,",
    "Please confirm the manufacturer’s maximum retail price (MRP) in INR, including taxes, for the listed products and variants. Leave any unconfirmed prices blank.",
    link
      ? "Please use this private link by " +
        new Date(expires).toLocaleDateString("en-IN") +
        ". You can complete the form or upload one spreadsheet. Share it only with your authorized pricing team.\n" +
        link
      : "Please fill in the MRP column of the attached spreadsheet and return it with the source and effective date. Keep the product and variant IDs unchanged.",
    "Thank you,\nGymDrobe",
  ].join("\n\n");
  return (
    <>
      <label>
        Message for {supplier}
        <textarea
          rows={7}
          style={{
            width: "100%",
            padding: 12,
            boxSizing: "border-box",
            fontSize: 16,
          }}
          readOnly
          value={message}
          onFocus={(e) => e.target.select()}
        />
      </label>
      <div className="pi-actions">
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(message);
              report("Message copied. Send it privately to your supplier.");
            } catch {
              report("Select the message above to copy it.");
            }
          }}
        >
          Copy message
        </button>
        {/* Keep the private message and bearer link out of tracked hrefs. */}
        <button
          type="button"
          className="pub-secondary"
          onClick={() => {
            window.location.href =
              "mailto:?subject=" +
              encodeURIComponent("GymDrobe MRP request") +
              "&body=" +
              encodeURIComponent(message);
          }}
        >
          Review in email app
        </button>
      </div>
      <p role="status">
        {copyResult ||
          "Review the message and choose who receives it. Nothing is sent automatically."}
      </p>
    </>
  );
}

export default function SupplierRequest({
  ref,
  source,
  plan,
  request,
  token,
  locked,
  mrps,
  onPreview,
  onStatus,
}) {
  const path = "/supplier-request/" + source.id;
  const [entry, setEntry] = useState();
  const [error, setError] = useState("");
  const [working, busy] = useState(false);
  const section = useRef(null),
    read = useRef(null),
    reply = useRef(null),
    writing = useRef(false);
  const supplier = plan?.supplier || source.brand || source.name;
  const received = entry?.submittedAt;
  const waiting = !!entry && !received && !entry.changed;
  const link = entry?.token
    ? window.location.origin + "/supplier/price-request#" + entry.token
    : "";
  const review = useMemo(
    () =>
      entry?.answers && plan?.rows
        ? reviewPrices(entry, plan.rows, mrps)
        : null,
    [entry, plan?.rows, mrps],
  );
  const status = requestStatus(entry, review);
  useEffect(() => {
    onStatus?.(status);
  }, [status, onStatus]);

  // Recheck on return from email or a closed tab. Never create a link or
  // change prices in a background check. Refreshes must not race writes.
  const refresh = useCallback(async () => {
    if (writing.current) return;
    read.current?.abort();
    const controller = new AbortController();
    read.current = controller;
    try {
      const load = async (query = "") =>
        (await request(token, path + query, "GET", null, controller.signal))
          .request;
      // A submitted reply is immutable. On later visits only fetch its status,
      // even when thousands of variants are in the original spreadsheet.
      let next = await load();
      if (!controller.signal.aborted && next?.submittedAt && !next.changed) {
        next =
          reply.current?.requestId === next.requestId
            ? reply.current
            : await load("?reply=1");
      }
      if (!controller.signal.aborted) {
        reply.current = next?.answers ? next : null;
        setEntry((previous) => refreshedRequest(previous, next));
        setError("");
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(e.message);
    }
  }, [path, request, token]);

  useEffect(() => {
    refresh();
    const resume = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      read.current?.abort();
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [refresh]);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 45000);
    return () => clearInterval(timer);
  }, [waiting, refresh]);

  async function run(fn) {
    if (writing.current) return;
    writing.current = true;
    read.current?.abort();
    busy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      writing.current = false;
      busy(false);
    }
  }
  function create() {
    if (!locked)
      return run(async () => {
        // A click may arrive before the initial status response.
        if (entry === undefined) {
          const { request: existing } = await request(token, path + "?reply=1");
          if (existing) {
            setEntry(existing);
            return;
          }
        }
        setEntry(await request(token, path, "POST", {}));
      });
  }
  function close() {
    if (
      received &&
      !window.confirm(
        "Remove this supplier reply? Save the verified prices first.",
      )
    )
      return;
    return run(async () => {
      await request(token, path, "DELETE", {
        requestId: entry.requestId,
        closeReply: !!received,
      });
      reply.current = null;
      setEntry(null);
    });
  }
  useImperativeHandle(ref, () => ({
    open() {
      const panel = section.current;
      if (!panel) return;
      for (let el = panel; el; el = el.parentElement)
        if (el.tagName === "DETAILS") el.open = true;
      panel.querySelector("summary")?.focus({ preventScroll: true });
      panel.scrollIntoView({ block: "start" });
      if (!entry && !error) create();
      else refresh();
    },
  }));

  if (!entry && !plan?.mrp?.missing && !error) return null;
  const other = review ? review.skipped - review.conflicts.length : 0;
  return (
    <details
      id="supplier-request"
      ref={section}
      style={{ overflowWrap: "anywhere" }}
    >
      <summary>
        {received
          ? "Review supplier prices"
          : waiting
            ? "Supplier price request"
            : "Request supplier prices"}
      </summary>
      {error && (
        <p role="alert">
          {error}{" "}
          <button
            type="button"
            className="pub-secondary"
            disabled={working}
            onClick={refresh}
          >
            Refresh request
          </button>
        </p>
      )}
      {entry?.changed ? (
        <p>
          The supplier changed. Close the previous request before sharing a new
          one.
        </p>
      ) : received ? (
        !review ? (
          <p role="status">Matching your supplier’s prices…</p>
        ) : (
          <>
            <p>
              Submitted by {entry.attestedBy} on{" "}
              {new Date(received).toLocaleDateString("en-IN")}.
            </p>
            {review.previewed > 0 && (
              <p role="status">
                {review.previewed} already in your preview. Review eligible
                products above before publishing.
              </p>
            )}
            {review.covered > 0 && (
              <p>
                {review.covered} already{" "}
                {review.covered === 1 ? "matches" : "match"} the current MRP.
              </p>
            )}
            {review.conflicts.length > 0 && (
              <details>
                <summary>
                  Conflicting prices kept out of this update ·{" "}
                  {review.conflicts.length}
                </summary>
                <PriceList items={review.conflicts} />
              </details>
            )}
            {other > 0 && (
              <p>
                Skipped {other} because product details changed or no longer
                match.
              </p>
            )}
            {review.lines.length > 0 && (
              <>
                <PriceList items={review.lines} />
                <p>
                  Confirm only after verifying the sender and these MRPs with
                  your supplier. This updates your preview and leaves live
                  prices unchanged.
                </p>
                <button
                  type="button"
                  disabled={locked || working}
                  onClick={() => onPreview(review.text)}
                >
                  Confirm {review.lines.length} supplier{" "}
                  {review.lines.length === 1 ? "price" : "prices"}
                </button>
              </>
            )}
          </>
        )
      ) : link ? (
        <>
          <p>
            {entry.count} {entry.count === 1 ? "option" : "options"} requested.
            This one-use link expires{" "}
            {new Date(entry.expires).toLocaleDateString("en-IN")}. Copy it
            before leaving this page.
          </p>
          <SupplierMessage
            key={entry.requestId}
            supplier={supplier}
            link={link}
            expires={entry.expires}
          />
        </>
      ) : waiting ? (
        <p role="status">
          Waiting for {supplier} to confirm prices. The private link expires{" "}
          {new Date(entry.expires).toLocaleDateString("en-IN")}. We’ll check for
          a reply automatically.
        </p>
      ) : (
        <>
          <p>
            Prepare one private link for all missing MRPs. Your supplier can
            complete one form or spreadsheet.
          </p>
          <button type="button" disabled={locked || working} onClick={create}>
            {working ? "Preparing…" : "Create private request"}
          </button>
        </>
      )}
      {!received && !entry?.changed && (
        <details>
          <summary>Use a spreadsheet instead</summary>
          <p>
            Attach this list to your request. Only missing prices are included.
          </p>
          <button
            type="button"
            className="pub-secondary"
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
          <SupplierMessage supplier={supplier} />
        </details>
      )}
      {entry && (
        <details>
          <summary>Manage request</summary>
          {received ? (
            <p>
              Replies are available for 30 days after the request was created.
            </p>
          ) : (
            <p>Lost the link? Revoke it before creating a new one.</p>
          )}
          <div className="pi-actions">
            {!received && (
              <button
                type="button"
                className="pub-secondary"
                disabled={working}
                onClick={refresh}
              >
                Check for reply
              </button>
            )}
            <button
              type="button"
              className="pub-secondary"
              disabled={working}
              onClick={close}
            >
              {received ? "Remove reply" : "Revoke link"}
            </button>
          </div>
        </details>
      )}
    </details>
  );
}
