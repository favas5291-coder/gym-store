// A long grid can contain hundreds of stock, price and offer deadlines.
// Keep one clock for all of them, including returning from the page cache.
export function createDeadlineClock() {
  const groups = new Map();
  let timer, next = Infinity;

  function reschedule() {
    clearTimeout(timer);
    next = Infinity;
    for (const deadline of groups.keys()) next = Math.min(next, deadline);
    if (groups.size) {
      timer = setTimeout(flush, Math.min(2147483647, Math.max(0, next - Date.now())));
    } else {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pageshow", flush);
    }
  }

  function flush() {
    const now = Date.now();
    const due = [];
    for (const [deadline, listeners] of groups) {
      if (deadline > now) continue;
      groups.delete(deadline);
      due.push(...listeners);
    }
    reschedule();
    for (const notify of due) notify();
  }

  return (deadline, notify) => {
    if (!Number.isFinite(deadline) || deadline <= 0) return;
    if (deadline <= Date.now()) {
      notify();
      return;
    }
    if (!groups.size) {
      document.addEventListener("visibilitychange", flush);
      window.addEventListener("pageshow", flush);
    }
    const listeners = groups.get(deadline) || new Set();
    groups.set(deadline, listeners);
    listeners.add(notify);
    if (deadline < next) reschedule();
    return () => {
      listeners.delete(notify);
      if (!listeners.size && groups.get(deadline) === listeners) {
        groups.delete(deadline);
        if (deadline === next) reschedule();
      }
    };
  };
}

export const watchPriceDeadline = createDeadlineClock();
