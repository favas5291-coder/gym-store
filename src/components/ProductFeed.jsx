import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigationType } from "react-router-dom";
import { cardIdentity, feedWindow } from "../utils/productPages.js";
import { beginBatch, finishBatch } from "../utils/storefrontTiming.js";
import ProductCard from "./ProductCard.jsx";
import "./ProductFeed.css";

const Card = memo(ProductCard);
const batchSize = 12;

function Batch({ rows, offset, offers, singleSize, className }) {
  const grid = useRef(null);
  const [photos, setPhotos] = useState(() => new Set());
  // Compact phone cards put a third row into the old 300px look-ahead.
  // On entry, spend bandwidth only on visible photos. Once browsing starts,
  // restore the normal lead distance, including when returning to a saved row.
  const [lookAhead, setLookAhead] = useState(() =>
    offset > 0 || !window.matchMedia("(max-width: 760px)").matches,
  );
  useEffect(() => {
    if (lookAhead || !window.IntersectionObserver) return;
    if (window.scrollY > 0) { setLookAhead(true); return; }
    const start = () => setLookAhead(true);
    window.addEventListener("scroll", start, { once: true, passive: true });
    return () => window.removeEventListener("scroll", start);
  }, [lookAhead]);
  const ids = rows.map(row => row.id).join(",");
  useEffect(() => {
    if (!window.IntersectionObserver) return;
    const observer = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting);
      if (!visible.length) return;
      for (const { target } of visible) observer.unobserve(target);
      setPhotos(previous => {
        const next = new Set(previous);
        for (const { target } of visible) next.add(target.dataset.productId);
        return next.size === previous.size ? previous : next;
      });
    }, { rootMargin: lookAhead ? "300px 0px" : "0px" });
    // Eager cards already have photos. Keep one observer for the remaining
    // batch instead of rebuilding it as each row approaches the viewport.
    for (const [index, card] of Array.from(grid.current.children).entries()) {
      if (offset + index >= 2 && !photos.has(card.dataset.productId)) observer.observe(card);
    }
    return () => observer.disconnect();
  }, [ids, offset, lookAhead]);

  return <div ref={grid} className={className} data-batch={offset / batchSize}>
    {rows.map((product, index) => (
      <Card key={cardIdentity(product)} product={product} matchedOffer={offers?.get(product)}
        priority={offset + index < 2}
        loadPhoto={offset + index < 2 || !window.IntersectionObserver || photos.has(String(product.id || product._id))}
        singleSize={singleSize} rememberSwatch={cardIdentity(product)} />
    ))}
  </div>;
}

// Keep at most five real batches, with measured space for everything outside
// the viewport. A single history entry owns the loaded extent and return card.
export default function ProductFeed({ rows, offers, singleSize, remote, onCount, className = "product-grid",
  nextLink, previousLink, scope = "", ready = true }) {
  const { key } = useLocation();
  const navigation = useNavigationType();
  const listKey = key + ":" + scope;
  const [saved] = useState(() => {
    const state = window.history.state;
    if (navigation !== "POP" || state?.gymdrobeFeed?.key !== listKey) return null;
    return { ...state.gymdrobeFeed, y: state.gymdrobeResultsY };
  });
  const [limit, setLimit] = useState(saved?.count || batchSize);
  const count = remote ? rows.length : Math.min(limit, rows.length);
  const groups = Math.ceil(count / batchSize);
  const [centre, setCentre] = useState(saved?.batch || 0);
  const heights = useRef(saved?.heights?.slice() || []);
  const list = useRef(null);
  const marker = useRef(null);
  const restored = useRef(!saved);
  const inFlight = useRef(false);
  const measurement = useRef(null);
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const hasMore = remote ? remote.hasMore : count < rows.length;
  const failed = !!remote?.moreError;
  const more = remote?.loadMore;
  const range = feedWindow(groups, centre, heights.current);

  useLayoutEffect(() => {
    onCount?.(count);
    if (remote && count > limit) setLimit(count);
    if (measurement.current && count > measurement.current.from) {
      if (measurement.current.keyboard) {
        const index = measurement.current.from;
        const batch = list.current.querySelector(`[data-batch="${Math.floor(index / batchSize)}"]`);
        batch?.children[index % batchSize]?.querySelector("a")?.focus();
      }
      finishBatch(measurement.current.started);
      measurement.current = null;
    }
    for (const block of list.current.querySelectorAll("[data-batch]")) {
      heights.current[Number(block.dataset.batch)] = block.getBoundingClientRect().height;
    }
    if (restored.current || !ready || (count < saved.count && hasMore)) return;
    restored.current = true;
    const original = list.current.querySelector(`[data-batch="${saved.batch}"]`)?.children[saved.index];
    const card = original?.dataset.productId === saved.id ? original :
      [...list.current.querySelectorAll("[data-product-id]")].find(el => el.dataset.productId === saved.id);
    const target = card ? window.scrollY + card.getBoundingClientRect().top - saved.top : saved.y;
    if (Number.isFinite(target)) window.scrollTo({ top: target, behavior: "instant" });
  }, [count, saved, ready, hasMore, onCount, range.first, range.end]);

  useEffect(() => {
    function remember(event) {
      if (!restored.current || (event.type === "click" && !event.target.closest?.("a[href]"))) return;
      const card = event.target.closest?.("[data-product-id]") ||
        [...list.current.querySelectorAll("[data-product-id]")].find(el => el.getBoundingClientRect().bottom > 100);
      const batch = Number(card?.closest("[data-batch]")?.dataset.batch) || 0;
      const index = card ? [...card.parentElement.children].indexOf(card) : 0;
      const snapshot = { key: listKey, count, batch, index, heights: heights.current.slice(0, groups),
        id: card?.dataset.productId, top: card?.getBoundingClientRect().top };
      try {
        window.history.replaceState({ ...window.history.state, gymdrobeResultsY: window.scrollY,
          gymdrobeFeed: snapshot }, "");
      } catch { /* Browser history storage may be restricted. */ }
    }
    document.addEventListener("click", remember, true);
    window.addEventListener("pagehide", remember);
    return () => {
      document.removeEventListener("click", remember, true);
      window.removeEventListener("pagehide", remember);
    };
  }, [count, groups, listKey]);

  useEffect(() => {
    if (groups <= 5) return;
    let frame;
    function update() {
      frame = null;
      if (!restored.current || !list.current) return;
      const top = -list.current.getBoundingClientRect().top;
      let index = 0, height = 0;
      while (index < groups - 1) {
        const size = heights.current[index] || heights.current[0] || 0;
        if (height + size >= top) break;
        height += size;
        index++;
      }
      setCentre(index);
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(update); }
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [groups]);

  const append = useCallback(async event => {
    if (!hasMore || !ready || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setPaused(false);
    const keyboard = event?.type === "click" && event.detail === 0;
    if (keyboard) setCentre(Math.floor(count / batchSize));
    measurement.current = { from: count, started: beginBatch(), keyboard };
    try {
      if (more) await more();
      else setLimit(current => current + batchSize);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, [hasMore, ready, more, count]);

  useEffect(() => {
    if (busy || !ready || !hasMore || paused) return;
    if (failed) {
      window.addEventListener("online", append);
      return () => window.removeEventListener("online", append);
    }
    // A hard reload while visiting a product can evict the route cache.
    if (!restored.current && count < saved.count) { append(); return; }
    if (!window.IntersectionObserver) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        append();
      }
    }, {rootMargin: "550px 0px"});
    observer.observe(marker.current);
    return () => observer.disconnect();
  }, [count, hasMore, ready, busy, failed, paused, saved, append]);

  function skip() {
    setPaused(true);
    const footer = document.querySelector("footer");
    footer?.setAttribute("tabindex", "-1");
    footer?.focus({ preventScroll: true });
    footer?.scrollIntoView({ block: "start", behavior: "instant" });
  }

  return <div className="product-feed">
    {previousLink && <Link className="text-link" rel="prev" to={previousLink}>Earlier products</Link>}
    <div ref={list} aria-busy={busy}>
      {range.before > 0 && <div aria-hidden="true" style={{height:range.before}} />}
      {Array.from({ length: range.end - range.first }, (_, index) => {
        const offset = (range.first + index) * batchSize;
        return <Batch key={offset} rows={rows.slice(offset, Math.min(count, offset + batchSize))}
          offset={offset} offers={offers} singleSize={singleSize} className={className} />;
      })}
      {range.after > 0 && <div aria-hidden="true" style={{height:range.after}} />}
    </div>
    {ready && <div className="feed-end" data-feed-end ref={marker}>
      <span role="status">{busy ? "Loading more products…" : failed ? "Couldn’t load more products."
        : hasMore ? "" : "You’ve reached the end."}</span>
      {hasMore && <>
        <button type="button" className="button secondary" onClick={append} disabled={busy}>
          {failed ? "Retry" : "Load more products"}
        </button>
        <button type="button" className="text-link" onClick={skip}>Skip to footer</button>
        {nextLink && <Link className="sr-only" tabIndex={-1} rel="next" to={nextLink}>Continue browsing products</Link>}
      </>}
    </div>}
  </div>;
}
