import { lazy, Suspense, useEffect, useState } from "react";
import HomeEditorial from "../components/HomeEditorial.jsx";
import { Link, useSearchParams } from "react-router-dom";
import { isNativeApp } from "../native/platform.js";
import { prefetchRoute, readyShoppingPage } from "../utils/routePrefetch.js";


const BrandPromotion = lazy(() => import("../components/BrandPromotion.jsx")
  .catch(() => ({ default: () => null })));

export default function Home() {
  const [params] = useSearchParams();
  const edit = params.get("edit");
  const [sections, setSections] = useState(() => ({page: readyShoppingPage("HomeProductSections")}));
  const [layout, setLayout] = useState();
  const [attempt, setAttempt] = useState(0);
  // Resolve the shared department module while visitors see the campaign.
  // The catalogue query starts only once a specific department is chosen.
  const [showPromotions, setShowPromotions] = useState(false);
  useEffect(() => {
    // Prioritise the department links, first product images and any immediate
    // navigation. Start the optional campaign on approach or when the browser
    // has finished loading the primary content and has idle capacity.
    let stopped = false, idle;
    const ready = () => {
      if (stopped) return;
      stopped = true;
      setShowPromotions(true);
    };
    function afterLoad() {
      if (stopped) return;
      if (window.requestIdleCallback) idle = window.requestIdleCallback(ready, { timeout: 1000 });
      else ready();
    }
    prefetchRoute("/shop");
    if (document.readyState === "complete") afterLoad();
    else window.addEventListener("load", afterLoad, { once: true });
    window.addEventListener("scroll", ready, { once: true, passive: true });
    return () => {
      stopped = true;
      window.removeEventListener("load", afterLoad);
      window.removeEventListener("scroll", ready);
      if (idle !== undefined) window.cancelIdleCallback?.(idle);
    };
  }, []);
  useEffect(() => {
    if (sections.page) return;
    let active = true;
    // Show the first product row as soon as its module resolves.
    import("../components/HomeProductSections.jsx").then(
      module => { if (active) setSections({page: module.default}); },
      () => { if (active) setSections({failed: true}); },
    );
    return () => { active = false; };
  }, [sections.page, attempt]);
  const HomeProductSections = sections.page;
  return <div className="cinematic-home">
    <HomeEditorial edit={edit} theme={layout?.style}>
      {showPromotions && <Suspense fallback={null}><BrandPromotion placement="home" onLayout={setLayout} /></Suspense>}
    </HomeEditorial>
    {HomeProductSections ? <HomeProductSections edit={edit} layout={layout} /> : <section className="gm-section catalog-status home-catalog-loading" role="status">
      {sections.failed ? <button type="button" onClick={() => { setSections({}); setAttempt(value => value + 1); }}>Retry collection</button> : "Loading products…"}
    </section>}
    {!isNativeApp() && <section className="gm-section home-app-discovery" aria-labelledby="home-app-title">
      <img src="/brand/external/gymdrobe-app-icon-1024.png" alt="" width="88" height="88" loading="lazy" />
      <div>
        <h2 id="home-app-title">GymDrobe on your home screen</h2>
        <p>Add the GymDrobe web app from your browser to shop and open your wishlist, bag and orders.</p>
        <Link className="button" to="/install">Get App</Link>
      </div>
    </section>}
  </div>;
}
