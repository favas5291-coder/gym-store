import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { changed, owner, summary } from "../services/inbox.js";

export default function InboxBell({ close, showLabel = false }) {
  const { token, loading, user, authError } = useAuth();
  const [badge, setBadge] = useState(null);
  const [revision, reload] = useState(0);
  const actor = !loading && !authError && (!token || user) && owner(token);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) reload(rev => rev + 1);
    };
    window.addEventListener(changed, refresh);
    window.addEventListener("gymdrobe-guest-access-changed", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = actor ? setInterval(refresh, 120000) : null;
    return () => {
      clearInterval(timer);
      window.removeEventListener(changed, refresh);
      window.removeEventListener("gymdrobe-guest-access-changed", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [actor]);
  useEffect(() => {
    if (!actor || document.hidden) return;
    let cancelled = false;
    const timer = setTimeout(() => summary(actor).then(({ unread }) => {
      if (!cancelled) setBadge({ actor, unread });
    }).catch(() => { if (!cancelled) setBadge(null); }), 1200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [actor, revision]);
  const count = actor && badge?.actor === actor && badge.unread > 0 ? badge.unread : 0;
  return <Link to="/notifications" onClick={close} aria-label={"Notifications" + (count ? ", " + count + " unread" : "")}
    style={{display:"inline-flex", alignItems:"center", gap:6}}>
    <Bell aria-hidden="true" size={17}/>{showLabel && "Notifications"}{count > 0 && <strong>{count > 99 ? "99+" : count}</strong>}
  </Link>;
}
