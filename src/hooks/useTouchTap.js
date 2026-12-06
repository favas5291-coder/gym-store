import { useRef } from "react";

// Mobile Safari and Chrome can omit the compatibility click after a valid tap.
// Consume that gesture before an overlay opens or closes to avoid click-through.
export default function useTouchTap(onTap) {
  const start = useRef(null);
  if (!onTap) return {};

  function track(event) {
    const touch = event.changedTouches[0];
    const first = start.current;
    if (!first || first.id !== touch.identifier ||
        Math.hypot(touch.clientX - first.x, touch.clientY - first.y) > 10) {
      start.current = null;
    }
  }

  return {
    onTouchStart(event) {
      const touch = event.touches[0];
      start.current = event.touches.length === 1
        ? { id: touch.identifier, x: touch.clientX, y: touch.clientY, time: event.timeStamp }
        : null;
    },
    onTouchMove: track,
    onTouchCancel() { start.current = null; },
    onTouchEnd(event) {
      track(event);
      const first = start.current;
      start.current = null;
      if (!first || event.touches.length || event.timeStamp - first.time > 500) return;
      const touch = event.changedTouches[0];
      if (event.currentTarget.contains(document.elementFromPoint(touch.clientX, touch.clientY))) {
        event.preventDefault();
        onTap();
      }
    },
  };
}
