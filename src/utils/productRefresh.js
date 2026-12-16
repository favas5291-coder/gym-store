// One schedule for a visible product. A read just before the deadline can
// still return the old observation, so recheck once on expiry as well.
export function nextDetailCheck(expiry, now, previous, resumed = false) {
  const earliest = Math.max(now, previous + 5000);
  if (resumed) return earliest;
  let due = previous + 60000;
  if (Number.isFinite(expiry)) {
    if (previous < expiry - 30000) due = Math.min(due, expiry - 30000);
    else if (previous < expiry) due = Math.min(due, expiry);
  }
  return Math.max(earliest, due);
}

export function monitorProduct(expiry, refresh) {
  let stopped = false, pending = false, timer;
  let previous = Date.now();
  function schedule(resumed = false) {
    clearTimeout(timer);
    if (stopped || pending || document.visibilityState === "hidden" || navigator.onLine === false) return;
    const now = Date.now();
    timer = setTimeout(check, nextDetailCheck(expiry, now, previous, resumed) - now);
  }
  async function check() {
    if (stopped || pending || document.visibilityState === "hidden" || navigator.onLine === false) return;
    pending = true;
    previous = Date.now();
    try {
      await refresh();
    } finally {
      pending = false;
      schedule();
    }
  }
  function resume(event) {
    if (event.type === "pageshow" && !event.persisted) return;
    if (event.type === "focus" && Date.now() - previous < 15000) return;
    schedule(true);
  }
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("online", resume);
  window.addEventListener("pageshow", resume);
  window.addEventListener("focus", resume);
  // Allow one early read for a page opened close to or after expiry.
  schedule(expiry <= previous + 30000);
  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("online", resume);
    window.removeEventListener("pageshow", resume);
    window.removeEventListener("focus", resume);
  };
}
