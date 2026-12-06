import { useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import useEditorRecovery from "./useEditorRecovery.jsx";

// Keep the revision on which the editor started. Existing write endpoints
// still perform their own version checks when the operator submits.
export default function useVersionedEditorDraft({ kind, saved, value, dirty, restore, conflict, enabled = true }) {
  const { user, token } = useAuth();
  const version = saved?.version ?? saved?.revision ?? null;
  const record = saved?.id || saved?._id || "new";
  const scope = JSON.stringify([user?.id || user?._id, user?.role, kind, record, enabled]);
  const [base, setBase] = useState({ scope, version });
  if (base.scope !== scope || (!dirty && base.version !== version)) {
    setBase({ scope, version });
  }
  const snapshot = useMemo(() => ({ value, version: base.version }), [value, base.version]);
  return useEditorRecovery({
    user, token, entity: enabled ? [kind, record] : null,
    value: snapshot, dirty,
    restore(previous) {
      setBase({ scope, version: previous.version });
      restore(previous.value);
      if (version !== previous.version) conflict();
    },
  });
}
