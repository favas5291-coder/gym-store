// Sample a single *document* navigation, finishing at the first route change
// or when backgrounded. Browser entries and event targets stay on the device.
export function pageGroup(pathname, search) {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return "home";
  if (path === "/shop") return new URLSearchParams(search).has("search") ? "search" : "shop";
  if (/^\/collections\/[^/]+$/.test(path)) return "shop";
  if (/^\/product\/[^/]+$/.test(path)) return "product";
  if (path === "/cart") return "cart";
  if (path === "/checkout") return "checkout";
  return null;
}

// Keep only the ten slowest interaction durations. The browser's total
// interaction count includes quick interactions below the timing threshold.
export function timingSample() {
  const slowest = [];
  let firstShift = 0, lastShift = 0, windowShift = 0;
  let lcp, cls;
  return {
    observe(type, entries) {
      for (const entry of entries) {
        const { startTime } = entry;
        if (type === "largest-contentful-paint") lcp = startTime;
        if (type === "layout-shift" && !entry.hadRecentInput) {
          if (!windowShift || startTime - lastShift >= 1000 || startTime - firstShift >= 5000) {
            firstShift = startTime;
            windowShift = 0;
          }
          lastShift = startTime;
          windowShift += entry.value;
          cls = Math.max(cls || 0, windowShift);
        }
        if (type === "event" && entry.interactionId && entry.duration > 0) {
          const saved = slowest.find(row => row.id === entry.interactionId);
          if (saved) saved.duration = Math.max(saved.duration, entry.duration);
          else slowest.push({ id: entry.interactionId, duration: entry.duration });
          slowest.sort((a, b) => b.duration - a.duration);
          if (slowest.length > 10) slowest.pop();
        }
      }
    },
    result(performance, observed) {
      const metrics = {};
      const nav = performance.getEntriesByType("navigation")[0];
      if (nav?.responseStart > 0 && !nav.activationStart) metrics.TTFB = Math.round(nav.responseStart);
      if (lcp > 0) metrics.LCP = Math.round(lcp);
      if (observed.has("layout-shift")) metrics.CLS = Number((cls || 0).toFixed(4));
      if (slowest.length && Number.isFinite(performance.interactionCount)) {
        const rank = Math.floor(performance.interactionCount / 50);
        if (slowest[rank]) metrics.INP = Math.round(slowest[rank].duration);
      }
      return metrics;
    },
  };
}

export function observeStorefront({ browser, endpoint, allowed, send }) {
  const { document, location, performance, PerformanceObserver } = browser;
  const page = pageGroup(location.pathname, location.search);
  if (!page || !allowed() || document.visibilityState !== "visible" || document.prerendering ||
      !PerformanceObserver || !performance?.getEntriesByType) return;

  const device = browser.matchMedia("(max-width: 760px)").matches ? "mobile" : "desktop";
  const measurements = timingSample();
  const observers = new Map();
  let done = false;
  for (const type of ["largest-contentful-paint", "layout-shift", "event"]) {
    if (!PerformanceObserver.supportedEntryTypes?.includes(type)) continue;
    try {
      const observer = new PerformanceObserver(list => measurements.observe(type, list.getEntries()));
      observer.observe({ type, buffered: true, ...(type === "event" ? { durationThreshold: 16 } : {}) });
      observers.set(type, observer);
    } catch { /* An unsupported observer must not fabricate a zero. */ }
  }

  function preference() { if (!allowed()) finish(); }
  function hidden() { if (document.visibilityState === "hidden") finish(); }
  function finish() {
    if (done) return;
    done = true;
    document.removeEventListener("visibilitychange", hidden);
    browser.removeEventListener("pagehide", finish);
    browser.removeEventListener("storage", preference);
    browser.removeEventListener("gymdrobe-speed-change", preference);
    browser.removeEventListener("gymdrobe-document-end", finish);
    for (const [type, observer] of observers) {
      measurements.observe(type, observer.takeRecords());
      observer.disconnect();
    }
    if (!allowed()) return;
    const metrics = measurements.result(performance, observers);
    if (!Object.keys(metrics).length) return;
    // Never use the authenticated request helper or persist an offline queue.
    send(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" },
      credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", keepalive: true,
      body: JSON.stringify({ page, device, metrics }),
    }).catch(() => {});
  }
  document.addEventListener("visibilitychange", hidden);
  browser.addEventListener("pagehide", finish);
  browser.addEventListener("storage", preference);
  browser.addEventListener("gymdrobe-speed-change", preference);
  browser.addEventListener("gymdrobe-document-end", finish);
}
