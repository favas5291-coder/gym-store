import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../services/shoppingReminders.js";
import "./ShoppingReminders.css";
export default function AdminShoppingReminders() {
  const { token } = useAuth();
  const [data, set] = useState(),
    [delay, setDelay] = useState("60"),
    [msg, note] = useState(""),
    [channel, choose] = useState("whatsapp"),
    [contact, to] = useState(""),
    [test, id] = useState(""),
    [busy, lock] = useState(false);
  async function load() {
    const v = await api("admin", token);
    set(v);
    setDelay(String(v.config.delay));
  }
  useEffect(() => {
    load().catch((e) => note(e.message));
  }, [token]);
  async function act(fn) {
    lock(true);
    try {
      await fn();
      await load();
      note("Updated.");
    } catch (e) {
      note(e.message);
    } finally {
      lock(false);
    }
  }
  const save = (b) => act(() => api("admin", token, b, "PATCH"));
  return (
    <main className="reminder-admin">
      <h1>Shopping reminders</h1>
      <p role="status">{msg}</p>
      {data && (
        <>
          <section>
            <h2>Delivery controls</h2>
            <p>
              {data.config.paused ? "Paused" : "Running"} ·{" "}
              {data.config.dryRun || !data.liveAllowed
                ? "Dry run"
                : "Live delivery"}
            </p>
            <label>
              Inactivity delay (minutes){" "}
              <input
                type="number"
                min="1"
                max="1440"
                value={delay}
                onChange={(e) => setDelay(e.target.value)}
              />
            </label>
            <button
              disabled={busy}
              onClick={() => save({ delay: Number(delay) })}
            >
              Save delay
            </button>
            <button
              disabled={busy}
              onClick={() => save({ paused: !data.config.paused })}
            >
              {data.config.paused ? "Resume" : "Pause"}
            </button>
            <button
              disabled={busy || (!data.liveAllowed && data.config.dryRun)}
              onClick={() => save({ dryRun: !data.config.dryRun })}
            >
              {data.config.dryRun
                ? "Enable live delivery"
                : "Switch to dry run"}
            </button>
          </section>
          <section>
            <h2>Senders</h2>
            {Object.entries(data.channels).map(([k, c]) => (
              <p key={k}>
                <b>{k === "email" ? "Email" : "WhatsApp"}</b> · {c.sender} ·{" "}
                {c.ready ? "Provider verified" : c.reason}
              </p>
            ))}
            {!data.keyReady && <p>Deployment encryption key required.</p>}
            {!data.liveAllowed && (
              <p>Live delivery is disabled in deployment settings.</p>
            )}
          </section>
          <section>
            <h2>Designated test contact</h2>
            <select
              aria-label="Test channel"
              value={channel}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="whatsapp">WhatsApp</option>
              <option value="email">Email</option>
            </select>
            <input
              aria-label="Test contact"
              value={contact}
              onChange={(e) => to(e.target.value)}
            />
            <button
              disabled={busy}
              onClick={() =>
                act(async () =>
                  id((await api("admin/test", token, { channel, contact })).id),
                )
              }
            >
              Send test
            </button>
            <label>
              Test reference{" "}
              <input value={test} onChange={(e) => id(e.target.value)} />
            </label>
            <button
              disabled={busy || !test}
              onClick={() =>
                act(() =>
                  api("admin/confirm-test", token, {
                    id: test,
                    received: true,
                  }),
                )
              }
            >
              Confirm receipt after testing opt-out
            </button>
          </section>
          <section>
            <h2>Activity</h2>
            <p>{data.pending} scheduled now</p>
            {[
              "cancelled",
              "suppressed",
              "dry-run",
              "sent",
              "delivered",
              "failed",
              "unknown",
            ].map((k) => (
              <span key={k}>
                {k} · {data.counts.find((x) => x._id === k)?.count || 0}　
              </span>
            ))}
            <button disabled={busy} onClick={() => act(load)}>
              Refresh
            </button>
            {data.recent.map((x) => (
              <p key={x._id}>
                {new Date(x.createdAt).toLocaleString()} · {x.channel} ·{" "}
                {x.reason}
              </p>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
