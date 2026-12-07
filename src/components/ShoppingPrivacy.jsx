import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { analyticsConfigured, getAnalyticsConsent, initAnalytics, setAnalyticsConsent, trackPageView } from "../utils/analytics.js";
import { advertisingConfigured, bindPrivacy, insightsConfigured, privacyScope, readChoices, saveChoices } from "../utils/shoppingPrivacy.js";

export default function ShoppingPrivacy() {
  const {pathname} = useLocation();
  const {user,token,loading} = useAuth();
  const scope = useMemo(()=>loading ? null : privacyScope(user,token),[loading,user,token]);
  const [editing,setEditing] = useState(false);
  const [analytics,setAnalytics] = useState(false), [ads,setAds] = useState(false);
  const [busy,setBusy] = useState(false), [error,setError] = useState("");
  const [choice,setChoice] = useState({});
  useLayoutEffect(()=>{ bindPrivacy(scope); return ()=>bindPrivacy(null); },[scope]);
  useEffect(()=>{
    function retryWithdrawal(){
      if (!scope) return;
      const saved = readChoices(scope);
      if (saved.pending && !saved.requestedAnalytics && !saved.requestedAds)
        saveChoices(scope,false,false).catch(()=>{});
    }
    function refresh(){
      const saved = scope ? readChoices(scope) : {};
      setChoice(saved); setAnalytics(Boolean(saved.analytics)); setAds(Boolean(saved.advertising));
      const permission = saved.analytics && !saved.pending && (!insightsConfigured || Date.parse(saved.expiresAt)>Date.now()) ? "granted":"denied";
      if (analyticsConfigured && getAnalyticsConsent() !== permission) setAnalyticsConsent(permission);
    }
    setEditing(false);setError("");refresh();retryWithdrawal();
    window.addEventListener("online",retryWithdrawal);
    window.addEventListener("storage",refresh);window.addEventListener("gymdrobe-privacy-change",refresh);
    return ()=>{window.removeEventListener("online",retryWithdrawal);window.removeEventListener("storage",refresh);window.removeEventListener("gymdrobe-privacy-change",refresh);};
  },[scope]);
  useEffect(()=>{
    if (scope && choice.analytics && !choice.pending && (!insightsConfigured || Date.parse(choice.expiresAt)>Date.now())) {
      initAnalytics(); trackPageView(pathname);
    }
  },[choice,scope,pathname]);
  async function choose(analysis,advertising){
    setBusy(true);setError("");
    try {await saveChoices(scope,analysis,advertising);setEditing(false);}
    catch {setError("Your choices could not be confirmed. Optional tracking is paused. Retry when connected.");setEditing(true);}
    finally {setBusy(false);}
  }
  if (!scope) return null;
  if (choice.changedAt && !editing && !choice.pending) return <button className="text-link" onClick={()=>setEditing(true)}>Shopping privacy choices</button>;
  return <section aria-label="Shopping privacy choices" className="gm-section">
    <h2>Shopping privacy choices</h2>
    <p>Choose how GymDrobe may use your shopping activity. You can change these choices here at any time.</p>
    {editing && <fieldset disabled={busy}><legend>Optional uses</legend>
      {(insightsConfigured || analyticsConfigured) && <label><input type="checkbox" checked={analytics} onChange={e=>setAnalytics(e.target.checked)}/> Shopping analytics and personalised interests{analyticsConfigured ? ", including Google Analytics" : ""}</label>}
      {advertisingConfigured && <label><input type="checkbox" checked={ads} onChange={e=>setAds(e.target.checked)}/> Meta advertising and measurement</label>}
    </fieldset>}
    <div className="purchase-actions">
      <button className="button" disabled={busy} onClick={()=>choose(insightsConfigured || analyticsConfigured,advertisingConfigured)}>Accept all</button>
      <button className="button secondary" disabled={busy} onClick={()=>choose(false,false)}>Reject optional</button>
      {editing ? <button disabled={busy} onClick={()=>choose(analytics,ads)}>Save choices</button> : <button onClick={()=>setEditing(true)}>Manage choices</button>}
    </div>
    {choice.pending && !busy && !error && <p role="status">Your change needs confirmation. Select your choices again to retry.</p>}
    {busy && <p role="status">Saving choices…</p>}{error && <p role="alert">{error}</p>}
  </section>;
}
