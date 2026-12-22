import { lazy, Suspense, useEffect, useState } from "react";
import HomeEditorial from "../components/HomeEditorial.jsx";
import { Link } from "react-router-dom";
import { isNativeApp } from "../native/platform.js";
import { prefetchRoute, readyShoppingPage } from "../utils/routePrefetch.js";


const BrandPromotion = lazy(() => import("../components/BrandPromotion.jsx")
  .catch(() => ({ default: () => null })));

export default function Home() {
  const [sections, setSections] = useState(() => ({page: readyShoppingPage("HomeProductSections")}));
  const [layout, setLayout] = useState();
  const [attempt, setAttempt] = useState(0);
  // Resolve the shared department module while visitors see the campaign.
  // The catalogue query starts only once a specific department is chosen.
  const [showPromotions, setShowPromotions] = useState(false);
  useEffect(() => {
    // The shop transition takes priority over below-the-fold imagery.
    // Allow campaigns to load independently if prefetch is slow or disabled.
    let active = true;
    const ready = () => {
      if (!active) return;
      active = false;
      window.clearTimeout(timer);
      setShowPromotions(true);
    };
    const timer = window.setTimeout(ready, 1200);
    const shop = prefetchRoute("/shop");
    if (shop) shop.then(ready, ready);
    else ready();
    return () => {
      active = false;
      window.clearTimeout(timer);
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
    <HomeEditorial />
    {showPromotions && <Suspense fallback={null}><BrandPromotion placement="home" onLayout={setLayout} /></Suspense>}
    {HomeProductSections ? <HomeProductSections layout={layout} /> : <section className="gm-section catalog-status home-catalog-loading" role="status">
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
