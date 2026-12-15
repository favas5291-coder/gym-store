import { useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { useStore } from "../context/StoreContext.jsx";
import {
  api,
  prep,
  activity,
  mark,
  selections,
} from "../services/shoppingReminders.js";
export default function ShoppingReminder({ view, manage = false }) {
  const { user, token } = useAuth(),
    { cart } = useStore();
  const [expanded, show] = useState(false),
    [channel, channelSet] = useState("whatsapp"),
    [contact, setContact] = useState(""),
    [future, setFuture] = useState(false),
    [challenge, setChallenge] = useState(""),
    [code, setCode] = useState(""),
    [message, note] = useState(""),
    [busy, lock] = useState(false),
    [enabled, setEnabled] = useState(false);
  const [availability, setAvailability] = useState(null);
  const seen = useRef("");
  const signature = JSON.stringify(view || null);
  useEffect(() => {
    if (view && seen.current !== signature) {
      seen.current = signature;
      activity(token, { kind: "view", view });
    }
  }, [signature, token, view]);
  function select(c) {
    channelSet(c);
    setContact(
      c === "email"
        ? user?.email || ""
        : user?.phone?.length === 10
          ? "+91" + user.phone
          : user?.phone || "",
    );
  }
  async function begin() {
    show(true);
    select(channel);
    api("availability", null)
      .then(setAvailability)
      .catch(() => {});
    try {
      if (token || (await import("../utils/guestCheckout.js")).guestAccess())
        setEnabled((await api("preference", token)).enabled);
    } catch { if (manage) note("Unable to check your reminder settings. Try again."); }
  }
  async function submit(e) {
    e.preventDefault();
    lock(true);
    note("");
    try {
      await prep(token);
      if (challenge) {
        await api("verify", token, { id: challenge, code });
        mark(token, true);
        setEnabled(true);
        setChallenge("");
        note("Your reminder is enabled.");
        show(false);
      } else {
        const response = await api("challenge", token, {
          channel,
          contact,
          scope: future ? "future" : view ? "product" : "cart",
          view,
          cart: selections(cart),
        });
        setChallenge(response.id);
        note("Enter the verification code sent to your contact.");
      }
    } catch (e) {
      note(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <section aria-label="Shopping reminder" className="shopping-reminder">
      {!expanded ? (
        <button type="button" onClick={begin}>
          {manage ? "Manage shopping reminders" : availability && availability.delay !== 60
            ? "Remind me in " + availability.delay + " minutes"
            : "Remind me in 1 hour"}
        </button>
      ) : (
        <form onSubmit={submit}>
          <strong>Shopping reminder</strong>
          {availability && (
            <p>
              {availability.liveEnabled
                ? ""
                : "Live reminders are off. Only designated test contacts can verify. "}
              {availability.delay}-minute inactivity delay.
            </p>
          )}
          {manage && enabled ? <p>Shopping reminders are enabled. Stop them below to change your choice.</p> : !challenge ? (
            <>
              <label>
                Channel{" "}
                <select
                  aria-label="Channel"
                  value={channel}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="whatsapp">WhatsApp</option>
                  <option value="email">Email</option>
                </select>
              </label>
              <label>
                {channel === "email"
                  ? "Email address"
                  : "WhatsApp number with country code"}{" "}
                <input
                  required
                  type={channel === "email" ? "email" : "tel"}
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                />
              </label>
              <p>
                {view
                  ? "Remind me once about this product."
                  : "Remind me once about this cart."}
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={future}
                  onChange={(e) => setFuture(e.target.checked)}
                />{" "}
                Send me future automatic shopping reminders through this
                channel.
              </label>
            </>
          ) : (
            <label>
              Verification code{" "}
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                pattern="[0-9]{6}"
              />
            </label>
          )}
          {!(manage && enabled) && <button disabled={busy}>
            {challenge ? "Verify and enable" : "Send verification code"}
          </button>}{" "}
          <button
            type="button"
            onClick={() => {
              show(false);
              setChallenge("");
            }}
          >
            Close
          </button>
          {enabled && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await api("stop", token, {});
                  mark(token, false);
                  setEnabled(false);
                  note("Shopping reminders stopped.");
                } catch (e) {
                  note(e.message);
                }
              }}
            >
              Stop shopping reminders
            </button>
          )}
        </form>
      )}
      <span role="status">{message}</span>
    </section>
  );
}
