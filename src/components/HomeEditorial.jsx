import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Dumbbell, ShoppingBag, Sparkles, StretchHorizontal, Truck } from "lucide-react";
import CampaignRail from "./CampaignRail.jsx";

const departments = [
  { gender: "Women", image: "women-hoodie", collection: "Studio collection", line: "Move freely", colour: "berry" },
  { gender: "Men", image: "men-hoodie", collection: "Training collection", line: "Built for reps", colour: "pine" },
];
const edits = {
  premium: "THE PREMIUM EDIT",
  wellness: "YOUR WELLNESS ROUTINE",
  top20: "THE TRAINING SHORTLIST",
};
const sizes = "(max-width: 700px) 91vw, (max-width: 1023px) 47vw, 33vw";
const previewSizes = "(max-width: 700px) 9vw, (max-width: 1023px) 47vw, 33vw";

async function campaignLoaded(event) {
  const image = event.currentTarget;
  image.style.removeProperty("visibility");
  const tile = image.parentElement;
  if (!document.documentElement.hasAttribute("data-home-boot") || tile.dataset.homeLead !== "") return;

  const source = image.currentSrc;
  delete tile.dataset.homePhoto;
  try {
    await image.decode();
    if (image.isConnected && image.currentSrc === source) tile.dataset.homePhoto = "ready";
  } catch {
    // A viewport change can replace the responsive candidate during decoding.
    // Its own load handler will report the status of the replacement.
    if (image.isConnected && image.currentSrc === source) tile.dataset.homePhoto = "error";
  }
}

function campaignFailed(event) {
  const image = event.currentTarget;
  image.style.visibility = "hidden";
  const tile = image.parentElement;
  if (tile.dataset.homeLead === "") tile.dataset.homePhoto = "error";
}

// Horizontal lazy loading varies by engine. Avoid competing with the first
// product images on phones until the shopper approaches the next slide.
function useCampaignApproach(lead = false) {
  const target = useRef(null);
  const [load, setLoad] = useState(lead);
  useEffect(() => {
    if (load) return;
    // The opening can mount before stylesheets have arrived. An unstyled
    // row makes every slide intersect in WebKit. Wait for an actual move on
    // phones, including keyboard, assistive focus and automatic rotation.
    const tile = target.current.parentElement;
    const rail = tile.closest(".gd-rail");
    const wide = window.matchMedia("(min-width: 701px)");
    let pending;
    const reveal = () => {
      clearTimeout(pending);
      if (wide.matches || (tile === document.activeElement && tile.matches(":focus-visible"))) {
        setLoad(true);
        return;
      }
      if (Math.abs(rail.scrollLeft) <= 3) return;
      // Tapping a partly visible department can scroll the rail just before
      // navigation. Do not start all subsequent campaign downloads on a tap.
      pending = setTimeout(() => {
        if (!tile.isConnected) return;
        const bounds = rail.getBoundingClientRect();
        const card = tile.getBoundingClientRect();
        if (card.left < bounds.right + bounds.width * .35 && card.right > bounds.left) setLoad(true);
      }, 100);
    };
    reveal();
    wide.addEventListener("change", reveal);
    rail.addEventListener("scroll", reveal, { passive: true });
    rail.addEventListener("focusin", reveal);
    return () => {
      clearTimeout(pending);
      wide.removeEventListener("change", reveal);
      rail.removeEventListener("scroll", reveal);
      rail.removeEventListener("focusin", reveal);
    };
  }, [load]);
  return [target, load];
}

function LaterArtwork({ image }) {
  const [target, load] = useCampaignApproach();
  return <img ref={target} src={load ? "/media/campaign/" + image + ".webp" : undefined}
    alt="" fetchPriority="low" decoding="async" />;
}

function Department({ entry, lead, browse }) {
  const { gender, image, colour, collection, line } = entry;
  const [target, approached] = useCampaignApproach(Boolean(lead));
  return <Link aria-label={browse ? (lead ? "Leggings" : "Joggers") : gender + "’s"} className={"department-tile gd-story " + colour}
    data-home-lead={lead ? "" : undefined}
    to={browse ? (lead ? "/shop?search=leggings" : "/collections/gym-joggers") : "/shop?gender=" + gender}>
    <img ref={target} src={`/media/campaign/${image}-736.webp?v=3`}
      srcSet={`/media/campaign/${image}-432.webp?v=3 432w, /media/campaign/${image}-736.webp?v=3 736w`}
      sizes={approached ? sizes : previewSizes} alt="" width="736" height="736" loading={lead ? "eager" : "lazy"}
      onLoad={campaignLoaded} onError={campaignFailed} fetchPriority={lead ? "high" : approached ? "auto" : "low"} />
    <div className="gd-story-lockup">{browse ? (lead ? "Studio" : "Track") : gender + "’s"} <i>edit</i></div>
    <div className="gd-story-caption">
      <div><small>{collection}</small><strong>{line}</strong></div>
      <span>{browse ? "Explore" : "Shop Now"} <ArrowRight aria-hidden /></span>
    </div>
  </Link>;
}

export default function HomeEditorial({ browse = false, edit, theme, children }) {
  return <section className="gd-editorial" aria-labelledby="department-heading">
    <h1 className="sr-only" id="department-heading">Gear for every workout.</h1>
    <div className="gd-ribbon" data-palette={theme?.palette}>
      <Sparkles aria-hidden />{(Object.hasOwn(edits,edit) && edits[edit]) || theme?.ribbon || "THE WORKOUT EDIT"}<Sparkles aria-hidden />
    </div>
    <CampaignRail live={!browse} autoRotate={theme?.rotate === true}>
      <Department entry={departments[0]} lead browse={browse} />
      {children}
      <Department entry={departments[1]} browse={browse} />
      <Link className="gd-story copper" to="/collections/compression-t-shirts">
        <LaterArtwork image="hero-mobile" />
        <div className="gd-story-lockup">Training <i>lab</i></div>
        <div className="gd-story-caption">
          <div><small>Compression T-shirts</small><strong>Close fit</strong></div>
          <span>{browse ? "Explore" : "Shop Now"} <ArrowRight aria-hidden /></span>
        </div>
      </Link>
      <Link className="gd-story plum" to="/collections/gym-bags">
        <LaterArtwork image="editorial" />
        <div className="gd-story-lockup">Kit <i>list</i></div>
        <div className="gd-story-caption">
          <div><small>Gym bags</small><strong>Pack for training</strong></div>
          <span>{browse ? "Explore" : "Shop Now"} <ArrowRight aria-hidden /></span>
        </div>
      </Link>
    </CampaignRail>
    <nav aria-label="Shopping shortcuts" className="gd-benefits">
      {browse ? <Link to="/play"><Sparkles aria-hidden />GymDrobe Play<ArrowRight aria-hidden /></Link> :
        <Link to="/find-gear"><Sparkles aria-hidden />Find my gear<ArrowRight aria-hidden /></Link>}
      <Link to="/brands"><ShoppingBag aria-hidden />Explore brands<ArrowRight aria-hidden /></Link>
      <Link to="/collections/gym-joggers"><StretchHorizontal aria-hidden />Shop joggers<ArrowRight aria-hidden /></Link>
      <Link to="/shop"><Dumbbell aria-hidden />All training gear<ArrowRight aria-hidden /></Link>
      <a href="/shipping-and-returns.html"><Truck aria-hidden />Delivery & returns<ArrowRight aria-hidden /></a>
    </nav>
  </section>;
}
