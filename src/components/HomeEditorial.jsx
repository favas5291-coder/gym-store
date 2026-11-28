import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { prefetchRoute } from "../utils/routePrefetch.js";
import doorMarkup from "./wardrobe-door.html?raw";
import "../styles/wardrobe.css";

const departments = [
  { gender: "Women", image: "women-hoodie" },
  { gender: "Men", image: "men-hoodie" },
];

const doorHtml = { __html: doorMarkup };
const sessionKey = "gymdrobe.wardrobe.opened.v1";

function initialWardrobeState() {
  if (window.gymdrobeWardrobeOpened) return "open";
  try { return sessionStorage.getItem(sessionKey) === "1" ? "open" : "closed"; }
  catch { return "closed"; }
}

export default function HomeEditorial() {
  const [state, setState] = useState(initialWardrobeState);
  const heading = useRef(null);
  const focusAfterOpening = useRef(false);
  const scrollToCollections = useRef(false);

  useEffect(() => {
    const syncBootAction = () => {
      if (initialWardrobeState() === "open") setState("open");
    };
    window.addEventListener("gymdrobe:wardrobe-opened", syncBootAction);
    syncBootAction();
    return () => window.removeEventListener("gymdrobe:wardrobe-opened", syncBootAction);
  }, []);

  useEffect(() => {
    if (state !== "opening") return;
    // Also finish if a backgrounded browser drops the CSS animationend event.
    const timer = setTimeout(() => setState("open"), 860);
    return () => clearTimeout(timer);
  }, [state]);

  useLayoutEffect(() => {
    if (state !== "open" || !focusAfterOpening.current) return;
    focusAfterOpening.current = false;
    // Do not steal focus if the shopper moved on during the reveal.
    if (document.activeElement === document.body || document.activeElement === null) {
      heading.current?.focus({ preventScroll: true });
    }
    if (scrollToCollections.current) {
      heading.current?.parentElement.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }, [state]);

  function activateDoor(event) {
    const control = event.target.closest("[data-wardrobe-open], [data-wardrobe-skip]");
    if (!control || state !== "closed") return;
    const skip = control.hasAttribute("data-wardrobe-skip");
    if (skip && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return;
    event.preventDefault();
    prefetchRoute("/shop");
    window.gymdrobeWardrobeOpened = true;
    try { sessionStorage.setItem(sessionKey, "1"); } catch { /* In-memory choice lasts for this app instance. */ }
    focusAfterOpening.current = true;
    scrollToCollections.current = skip;
    const immediate = skip || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setState(immediate ? "open" : "opening");
  }

  return (
    <section className="department-campaign wardrobe-experience" data-wardrobe-state={state} aria-labelledby="department-heading">
      {state !== "open" && (
        <div className="wardrobe-slot" onClick={activateDoor}
          inert={state === "opening"}
          onAnimationEnd={event => {
            if (event.animationName === "wardrobe-turn") setState("open");
          }}
          dangerouslySetInnerHTML={doorHtml} />
      )}
      <div id="wardrobe-collections" className="wardrobe-collections">
        <h1 className="sr-only" id="department-heading" tabIndex="-1" ref={heading}>Shop collections</h1>
        {departments.map(({ gender, image }, index) => (
          <Link key={gender} className="department-tile wardrobe-collection" data-home-lead={index === 0 ? "" : undefined} to={`/shop?gender=${gender}`}>
            <img src={`/media/campaign/${image}-736.webp?v=3`}
              srcSet={`/media/campaign/${image}-432.webp?v=3 432w, /media/campaign/${image}-736.webp?v=3 736w`}
              sizes="100vw" alt="" width="736" height="736"
              loading={index === 0 ? "eager" : "lazy"} fetchPriority={index === 0 ? "high" : "auto"} />
            <span>Shop {gender}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
