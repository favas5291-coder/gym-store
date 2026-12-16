// A continuation begins at the request (or local page expansion). A commit
// emits only its monotonic start time, never a URL, cursor or product.
export function beginBatch() {
  return performance.now();
}

export function finishBatch(startedAt) {
  if (typeof window !== "undefined" && Number.isFinite(startedAt)) {
    window.dispatchEvent(new CustomEvent("gymdrobe-cards-ready", { detail: startedAt }));
  }
}
