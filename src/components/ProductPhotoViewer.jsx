import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import Modal from "./Modal.jsx";
import { productZoomSource } from "../utils/responsiveProductImage.js";
import "./ProductPhotoViewer.css";

const INITIAL_VIEW = { scale: 1, x: 0, y: 0 };
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function pointerGeometry(points) {
  const [first, second] = points.values();
  if (!second) return { x: first.x, y: first.y, distance: 0 };
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    distance: Math.hypot(first.x - second.x, first.y - second.y),
  };
}

function PhotoSurface({ source, preview, alt, index, count, onMove }) {
  const stage = useRef(null);
  const image = useRef(null);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const view = useRef(INITIAL_VIEW);
  const [transform, setTransform] = useState(INITIAL_VIEW);
  const [sharp, setSharp] = useState("");
  const [failed, setFailed] = useState(null);
  const displayed = sharp || (failed === preview?.url ? source : preview?.url) || source;
  const unavailable = displayed === failed;
  const [wantsSharp, setWantsSharp] = useState(false);
  const requestedSharp = wantsSharp ? productZoomSource(source) : "";
  // A new frame appears immediately using the already-decoded product or thumb.
  // Keep it visible while the sharper copy downloads and decodes.
  useEffect(() => {
    const url = requestedSharp || (preview?.thumbnail ? source : "");
    if (!url || url === preview?.url || url === sharp) return;
    let active = true;
    const next = new Image();
    next.decoding = "async";
    next.onload = async () => {
      try {
        await next.decode();
        if (active) setSharp(url);
      } catch { /* Keep the visible copy if the larger image cannot decode. */ }
    };
    next.src = url;
    return () => { active = false; };
  }, [source, preview, requestedSharp, sharp]);

  function setView(scale, x = 0, y = 0) {
    const box = stage.current;
    const photo = image.current;
    if (!box || !photo) return;
    const width = box.clientWidth, height = box.clientHeight;
    const fit = Math.min(width / (photo.naturalWidth || width), height / (photo.naturalHeight || height));
    const nextScale = clamp(scale, 1, 4);
    if (nextScale > 1) setWantsSharp(true);
    const dx = Math.max(0, ((photo.naturalWidth || width) * fit * nextScale - width) / 2);
    const dy = Math.max(0, ((photo.naturalHeight || height) * fit * nextScale - height) / 2);
    const next = { scale: nextScale, x: clamp(x, -dx, dx), y: clamp(y, -dy, dy) };
    view.current = next;
    setTransform(next);
  }

  function zoomAt(scale, from, to = from, original = view.current) {
    const box = stage.current.getBoundingClientRect();
    const originX = box.left + box.width / 2, originY = box.top + box.height / 2;
    const ratio = clamp(scale, 1, 4) / original.scale;
    setView(scale, to.x - originX - (from.x - originX - original.x) * ratio,
      to.y - originY - (from.y - originY - original.y) * ratio);
  }

  function startGesture(canSwipe) {
    gesture.current = { ...pointerGeometry(pointers.current), view: view.current, canSwipe };
  }

  function pointerDown(event) {
    if (event.button !== 0 || pointers.current.size >= 2) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    startGesture(pointers.current.size === 1 && view.current.scale === 1);
  }

  function pointerMove(event) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const point = pointerGeometry(pointers.current);
    const start = gesture.current;
    if (start.distance > 0 && pointers.current.size === 2) {
      zoomAt(start.view.scale * point.distance / start.distance, start, point, start.view);
    } else if (start.view.scale > 1) {
      setView(start.view.scale, start.view.x + point.x - start.x, start.view.y + point.y - start.y);
    }
  }

  function pointerEnd(event) {
    if (!pointers.current.delete(event.pointerId)) return;
    const start = gesture.current;
    if (pointers.current.size) {
      startGesture(false);
    } else {
      gesture.current = null;
      const dx = event.clientX - start.x, dy = event.clientY - start.y;
      if (event.type === "pointerup" && start.canSwipe && count > 1 &&
          Math.abs(dx) > 45 && Math.abs(dx) > 1.4 * Math.abs(dy)) {
        onMove(dx < 0 ? 1 : -1);
      }
    }
  }

  useEffect(() => {
    function keydown(event) {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key === "ArrowLeft" && count > 1) onMove(-1);
      else if (event.key === "ArrowRight" && count > 1) onMove(1);
      else if (event.key === "+" || event.key === "=") setView(view.current.scale + 1);
      else if (event.key === "-") setView(view.current.scale - 1);
      else if (event.key === "0") setView(1);
      else return;
      event.preventDefault();
    }
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [count, onMove]);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      const { scale, x, y } = view.current;
      if (scale > 1) setView(scale, x, y);
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  return <>
    <div className="gd-viewer-stage" ref={stage} data-zoomed={transform.scale > 1}
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd}
      onPointerCancel={pointerEnd} onLostPointerCapture={pointerEnd}
      onDoubleClick={event => zoomAt(view.current.scale > 1 ? 1 : 2, {x: event.clientX, y: event.clientY})}>
      {unavailable ? <div className="gd-viewer-unavailable" role="status">
        <p>Photo unavailable</p>
        <button type="button" onPointerDown={event => event.stopPropagation()} onClick={() => setFailed(null)}>Retry photo</button>
      </div> : (
        <img ref={image} src={displayed} alt={alt} draggable={false} onError={() => setFailed(displayed)}
          style={{ transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` }} />
      )}
    </div>
    <div className="gd-viewer-controls">
      <div className="gd-viewer-pages">
        {count > 1 && <button type="button" aria-label="Previous photo" onClick={() => onMove(-1)}><ChevronLeft /></button>}
        <span role="status" aria-live="polite">Photo {index + 1} of {count}</span>
        {count > 1 && <button type="button" aria-label="Next photo" onClick={() => onMove(1)}><ChevronRight /></button>}
      </div>
      <div className="gd-viewer-zoom">
        <button type="button" aria-label="Zoom out" disabled={transform.scale <= 1} onClick={() => setView(view.current.scale - 1)}><ZoomOut /></button>
        <button type="button" aria-label="Zoom in" disabled={unavailable || transform.scale >= 4} onClick={() => setView(view.current.scale + 1)}><ZoomIn /></button>
      </div>
    </div>
  </>;
}

export default function ProductPhotoViewer({ name, color, images, initialIndex, previews, onClose }) {
  const [selected, setSelected] = useState(initialIndex);
  const index = Number.isInteger(selected) && selected >= 0 && selected < images.length ? selected : 0;
  const source = images[index];
  const move = useCallback(delta => {
    const control = document.activeElement?.closest(".gd-viewer-controls button");
    const label = control?.ariaLabel;
    setSelected(value => (value + delta + images.length) % images.length);
    if (label) requestAnimationFrame(() => {
      document.querySelector(`dialog.gd-photo-viewer button[aria-label="${CSS.escape(label)}"]`)?.focus({preventScroll:true});
    });
  }, [images.length]);

  return <Modal title={name} className="gd-photo-viewer" closeOnTouchRelease onClose={onClose}>
    <PhotoSurface key={source} source={source} preview={previews.get(source)} index={index}
      count={images.length} onMove={move}
      alt={`${name}${color ? " · " + color : ""}, photo ${index + 1} of ${images.length}`} />
  </Modal>;
}
