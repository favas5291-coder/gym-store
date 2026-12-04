import { useState, useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

// Order searches may contain customer details. Keep the view in this tab's
// memory, scoped to the administrator and the particular navigation entry.
const entries = new Map();

export function useDashboardListState(initial) {
  const location = useLocation();
  const { user } = useAuth();
  const entry = JSON.stringify([user.id || user._id, user.role, location.pathname, location.key]);
  const [active, setActive] = useState(() => ({ entry, view: entries.get(entry) || initial }));
  if (active.entry !== entry) {
    setActive({ entry, view: entries.get(entry) || initial });
  }
  useLayoutEffect(() => {
    entries.set(active.entry, active.view);
    if (entries.size > 100) entries.delete(entries.keys().next().value);
  }, [active]);
  function change(patch) {
    setActive(current => current.entry === entry
      ? { entry, view: { ...current.view, ...patch } }
      : current);
  }
  return [active.view, change];
}
