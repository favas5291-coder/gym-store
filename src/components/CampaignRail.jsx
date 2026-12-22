import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

// Use native scroll snapping for touch and trackpads. Keep mouse drag separate
// from activation, including when a pointer moves over a link during the drag.
export default function CampaignRail({ children, live, autoRotate = false }) {
  const rail = useRef(null);
  const drag = useRef(null);
  const moved = useRef(false);
  const [edges, setEdges] = useState({ start: true, end: false });
  const [paused, setPaused] = useState(false);

  function move(step) {
    const el = rail.current;
    // The final desktop position can be a fraction of a card. Move to
    // adjacent reachable snap points, including that partial last step.
    const cards = Array.from(el.children);
    if (cards.length < 2) return;
    const limit = Math.max(0, el.scrollWidth - el.clientWidth);
    const stops = cards.map(card => Math.min(limit, card.offsetLeft - cards[0].offsetLeft));
    const x = el.scrollLeft;
    const target = step === "first" ? 0 : step === "last" ? limit :
      step === 1 ? stops.find(stop => stop > x + 2) ?? limit :
      step === -1 ? stops.reverse().find(stop => stop < x - 2) ?? 0 :
      stops.reduce((a, b) => Math.abs(b - x) < Math.abs(a - x) ? b : a);
    el.scrollTo({ left: target });
  }
  useEffect(() => {
    const el = rail.current;
    const update = () => {
      const start = el.scrollLeft < 2;
      const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
      setEdges(prev => prev.start === start && prev.end === end ? prev : { start, end });
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    const mutations = new MutationObserver(update);
    mutations.observe(el, { childList: true });
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      mutations.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [children]);
  useEffect(() => {
    if (!autoRotate || paused) return;
    const el = rail.current;
    const timer = setInterval(() => {
      if (document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
        el.matches(":hover, :focus-within") || el.getBoundingClientRect().bottom < 0) return;
      move(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 ? "first" : 1);
    }, 6500);
    return () => clearInterval(timer);
  }, [autoRotate, paused]);

  function end(event) {
    if (drag.current?.id !== event.pointerId) return;
    const el = rail.current;
    drag.current = null;
    if (!moved.current) return;
    delete el.dataset.dragging;
    move(0);
  }
  return <div className="gd-rail-frame">
    <div className={live ? "gd-rail gd-promo" : "gd-rail"} data-placement={live ? "home" : undefined} role="group" aria-label="Featured collections" ref={rail}
      onDragStart={e => e.preventDefault()}
      onPointerDown={e => {
        moved.current = false;
        if (e.pointerType === "mouse" && e.button === 0)
          drag.current = { x: e.clientX, scroll: rail.current.scrollLeft, id: e.pointerId };
      }}
      onPointerMove={e => {
        const start = drag.current;
        if (!start || e.pointerId !== start.id || !e.buttons) return;
        const delta = start.x - e.clientX;
        if (!moved.current && Math.abs(delta) < 6) return;
        const el = rail.current;
        if (!moved.current) {
          moved.current = true;
          el.setPointerCapture(e.pointerId);
          el.dataset.dragging = "";
        }
        el.scrollLeft = start.scroll + delta;
      }}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onClickCapture={e => { if (moved.current && e.detail) { e.preventDefault(); e.stopPropagation(); } }}
      onKeyDown={e => {
        const step = { ArrowRight: 1, ArrowLeft: -1, Home: "first", End: "last" }[e.key];
        if (step && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          const el = rail.current;
          const cards = Array.from(el.children);
          const current = cards.indexOf(e.target.closest("a"));
          const index = step === "first" ? 0 : step === "last" ? cards.length - 1 :
            Math.min(cards.length - 1, Math.max(0, current + step));
          cards[index]?.focus({ preventScroll: true });
          el.scrollTo({ left: cards[index].offsetLeft - cards[0].offsetLeft });
        }
      }}>{children}</div>
    <button type="button" aria-label="Previous campaign" className="gd-direction gd-prev"
      disabled={edges.start} onClick={() => move(-1)}><ChevronLeft aria-hidden /></button>
    <button type="button" aria-label="Next campaign" className="gd-direction gd-next"
      disabled={edges.end} onClick={() => move(1)}><ChevronRight aria-hidden /></button>
    {autoRotate && <button type="button" className="gd-motion" onClick={() => setPaused(!paused)}>
      {paused ? "Play slides" : "Pause slides"}
    </button>}
  </div>;
}
