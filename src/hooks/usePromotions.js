import { useEffect, useState } from "react";
import { getAnalyticsConsent } from "../utils/analytics.js";
import { orderableOffer } from "../utils/productPurchase.js";
import { activeCampaigns, promotionMeasurementAllowed } from "../utils/promotions.js";

const root = (import.meta.env.VITE_API_URL || "http://localhost:5000/api").trim().replace(/\/+$/, "") + "/promotions";
const read = { credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" };
const pending = { loading: true, campaigns: [] };

// Keep only the current response in memory. Hide expired creatives even if the
// next request fails. Browsers restored from back/forward cache recheck too.
export default function usePromotions(path) {
  const [snapshot, setSnapshot] = useState(pending);
  useEffect(() => {
    if (!path) return;
    let closed = false, current, timer, expiry;
    function publish(campaigns) {
      window.clearTimeout(expiry);
      const live = activeCampaigns(campaigns, Date.now(), orderableOffer);
      setSnapshot({ path, campaigns: live });
      const soonest = Math.min(...live.filter(item => item.endsAt).map(item => Date.parse(item.endsAt)));
      if (soonest <= Date.now() + 120000) {
        expiry = window.setTimeout(() => publish(live), Math.max(0, soonest - Date.now()));
      }
    }
    async function refresh() {
      if (document.hidden || closed || current) return;
      window.clearTimeout(timer);
      const controller = current = new AbortController();
      const deadline = window.setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch(root + path, { ...read, signal: controller.signal });
        if (closed) return;
        if (response.status === 404) return publish([]);
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!data?.success) throw new Error();
        if (!closed) publish(path.startsWith("/") ? [data.campaign] : data.campaigns);
      } catch {
        if (!closed) {
          window.clearTimeout(expiry);
          setSnapshot({ path, campaigns: [], error: true });
        }
      } finally {
        window.clearTimeout(deadline);
        current = null;
        if (!closed) timer = window.setTimeout(refresh, 60000);
      }
    }
    const restored = event => { if (event.persisted) refresh(); };
    refresh();
    window.addEventListener("pageshow", restored);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      closed = true;
      current?.abort();
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [path]);
  return snapshot.path === path ? snapshot : pending;
}

export function measureCampaign(id, eventId, type, placement) {
  if (!eventId || document.hidden || !promotionMeasurementAllowed(getAnalyticsConsent(), navigator)) return false;
  fetch(root + "/" + id + "/events", {
    ...read, method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventId, type, placement }),
  }).catch(() => {});
  return true;
}
