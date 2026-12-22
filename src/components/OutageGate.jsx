import { useCallback, useEffect, useRef, useState } from "react";
import { BrowserRouter } from "react-router-dom";
import OutageDirectory from "./OutageDirectory.jsx";

const base = (import.meta.env.VITE_API_URL || "").trim().replace(/\/+$/, "");

async function readJson(url, signal) {
  const response = await fetch(url, {
    signal, credentials: "omit", cache: "no-store", redirect: "error",
    referrerPolicy: "no-referrer", headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Unavailable");
  return response.json();
}

export default function OutageGate({ onRecovered }) {
  const [items, setItems] = useState(null);
  const [checking, setChecking] = useState(false);
  const active = useRef(null);
  const check = useCallback(async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setChecking(true);
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const result = await readJson(base + "/products?view=cards&limit=1", controller.signal);
      const card = Array.isArray(result?.products) && result.products[0];
      if (!controller.signal.aborted && result?.success === true && result.view === "cards" &&
          /^[0-9a-f]{24}$/i.test(card?.id || card?._id || "") && typeof card.name === "string" && card.name.trim()) {
        onRecovered();
      }
    } catch {
      // A billing suspension can also surface as a network or CORS failure.
    } finally {
      clearTimeout(timer);
      active.current = null;
      setChecking(false);
    }
  }, [onRecovered]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    readJson("/browse-directory.json", controller.signal)
      .then(data => {
        if (data?.navigationOnly !== true || !Array.isArray(data.items) || !data.items.length) {
          throw new Error("Missing directory");
        }
        setItems(data.items);
      })
      .catch(() => setItems([]))
      .finally(() => clearTimeout(timer));
    check();
    const refresh = () => { if (document.visibilityState === "visible" && navigator.onLine !== false) check(); };
    const interval = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      clearTimeout(timer);
      controller.abort();
      active.current?.abort();
    };
  }, [check]);

  if (!items) return <p role="status">Opening the GymDrobe catalogue…</p>;
  if (!items.length) return (
    <main style={{ margin: "12vh auto", maxWidth: 520, padding: 24 }}>
      <h1>GymDrobe</h1>
      <p>Ordering is paused and the saved catalogue couldn’t load.</p>
      <a href="/shop">Retry catalogue</a> · <a href="/shipping-and-returns.html">Shipping and returns</a>
    </main>
  );
  return (
    <BrowserRouter>
      <OutageDirectory items={items} onRetry={check} checking={checking} />
    </BrowserRouter>
  );
}
