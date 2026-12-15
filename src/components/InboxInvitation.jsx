import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { inbox, owner, startGuest, invalidate, summary } from "../services/inbox.js";
import { copy, locale } from "../services/inboxCopy.js";
import "./Inbox.css";

const declined = "gymdrobe-guest-inbox-declined";
function dismissed() {
  try { return localStorage.getItem(declined) === "yes"; } catch { return false; }
}
export function useInboxActor() {
  const { token, loading, user, authError } = useAuth();
  const [, check] = useState(0);
  useEffect(() => {
    const sync = () => check(x => x + 1);
    window.addEventListener("gymdrobe-guest-access-changed", sync);
    return () => window.removeEventListener("gymdrobe-guest-access-changed", sync);
  }, []);
  return loading || authError || (token && !user) ? null : owner(token);
}

export default function InboxInvitation({ frozen = false }) {
  const actor = useInboxActor();
  const [state, setState] = useState(null);
  const [busy, lock] = useState(false);
  const [error, fail] = useState(false);
  const [saved, setSaved] = useState(null);
  const language = locale();
  const t = copy(language);
  useEffect(() => {
    let cancelled = false;
    if (actor) summary(actor).then(data => {
      if (!cancelled) setState({ actor, ...data.preferences });
    }).catch(() => {}); // Checkout remains available if alerts are offline.
    return () => { cancelled = true; };
  }, [actor]);
  if (actor === null) return null;
  if (saved === actor) return <div className="gd-invite" role="status" lang={language}>{t.confirm} <Link to="/notifications">{t.edit}</Link></div>;
  if ((actor && (state?.actor !== actor || state.decided)) || ((!actor || actor.startsWith("gco_")) && dismissed())) return null;
  async function decide(allow) {
    if (busy || frozen) return;
    lock(true); fail(false);
    try {
      if (!actor && !allow) {
        try { localStorage.setItem(declined, "yes"); } catch {}
        setSaved("");
        return;
      }
      const id = actor || await startGuest();
      await inbox(id, "/preferences", "PATCH", allow
        ? { orders: true, payments: true, delivery: true, returns: true, language }
        : { decided: true });
      setSaved(id);
      invalidate(id);
    } catch { fail(true); }
    finally { lock(false); }
  }
  return <section className="gd-invite" lang={language} aria-label={t.title}>
    <strong><Bell aria-hidden="true" size={18}/>{t.ask}</strong>
    <p>{t.explain}</p>
    {(!actor || actor.startsWith("gco_")) && <p>{t.who}</p>}
    <div>
      <button type="button" disabled={busy || frozen} onClick={() => decide(true)}>{t.yes}</button>
      <button type="button" disabled={busy || frozen} onClick={() => decide(false)}>{t.no}</button>
    </div>
    {error && <p role="alert">{t.failed}</p>}
  </section>;
}
