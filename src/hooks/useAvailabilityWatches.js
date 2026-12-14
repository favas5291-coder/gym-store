import { useEffect, useRef, useState } from "react";
import { readStorage, writeStorage } from "../utils/storage.js";
import { validWatches, watchKey, canAlert } from "../utils/availabilityWatch.js";
import { readProductDetail } from "../services/productApi.js";

const read = key => validWatches(readStorage(key, []));
const interval = 300000;
const paused = () => document.visibilityState === "hidden" ||
  /^\/(admin|checkout|order-success|supplier)(\/|$)/.test(window.location.pathname);

export function useAvailabilityWatches(key, notify) {
  const [alerts, setAlerts] = useState(() => read(key));
  const lastCheck = useRef(new Map());
  const ids = JSON.stringify([...new Set(alerts.map(w => w.id))]);
  useEffect(() => {
    const sync = event => {
      if (event.key === null || event.key === key) setAlerts(read(key));
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);

  useEffect(() => {
    const queue = JSON.parse(ids);
    const checks = lastCheck.current;
    for (const id of checks.keys()) if (!queue.includes(id)) checks.delete(id);
    if (!queue.length) return;
    // One public request per distinct watched product per cycle, even for
    // several sizes. Share in-flight requests and never poll background tabs.
    let stopped = false, running = false, timer, position = 0;
    const schedule = (delay = 2000) => {
      clearTimeout(timer);
      if (!stopped && !running && document.visibilityState !== "hidden") {
        timer = setTimeout(check, delay);
      }
    };
    const check = async () => {
      if (paused()) return schedule(60000);
      const id = queue[position];
      running = true;
      try {
        if (Date.now() - (checks.get(id) || 0) < 60000) return;
        checks.set(id, Date.now());
        const product = await readProductDetail("/products/" + encodeURIComponent(id) + "?view=detail", { fresh: true });
        if (stopped || paused()) return;
        const recovered = [];
        // Re-read after the request to honour changes in another tab and
        // never restore a removed watch from a stale React snapshot.
        const next = read(key).map(w => {
          if (w.id !== id) return w;
          const ready = canAlert(w, product);
          if (ready && !w.ready) recovered.push([w.color, w.size].filter(Boolean).join(" "));
          return { ...w, ready, checked: Date.now() };
        });
        if (writeStorage(key, next)) {
          setAlerts(next);
          if (recovered.length) {
            const label = [product.name, ...recovered].filter(Boolean).join(" · ");
            notify(label + " is back in stock. See your watches.", "info");
          }
        }
      } catch {
        // A failed read must not announce a restock or reset an alert.
      } finally {
        running = false;
        position = (position + 1) % queue.length;
        schedule(position ? 2000 : interval);
      }
    };
    const resume = () => schedule();
    schedule();
    document.addEventListener("visibilitychange", resume);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [ids, key, notify]);

  function toggleAlert(watch) {
    const current = read(key);
    const next = current.filter(w => watchKey(w) !== watchKey(watch));
    const adding = next.length === current.length;
    if (adding) next.push(watch);
    if (!writeStorage(key, next)) return notify("Unable to change this alert on this device.", "error");
    setAlerts(next);
    notify(adding ? "Stock alert saved on this device." : "Stock alert removed.");
  }
  return { alerts, toggleAlert };
}
