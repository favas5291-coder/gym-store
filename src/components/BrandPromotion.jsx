import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import usePromotions, { measureCampaign } from "../hooks/usePromotions.js";
import { promotionMedia } from "../utils/promotions.js";
import { ProductImage } from "./StorefrontShared.jsx";
import { orderableOffer } from "../utils/productPurchase.js";
import "./BrandPromotion.css";

function Artwork({ campaign, priority }) {
  const desktop = promotionMedia(campaign.image);
  const mobile = promotionMedia(campaign.mobileImage);
  const [failed, setFailed] = useState(false);
  const item = campaign.products[0];
  const offer = orderableOffer(item);
  return !failed && (desktop || mobile) ? (
    <picture className="gd-promo-art">
      {mobile && <source media="(max-width: 640px)" srcSet={mobile} />}
      <img src={desktop || mobile} loading={priority ? "eager" : "lazy"} alt="" decoding="async"
        referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    </picture>
  ) : <div className="gd-promo-art"><ProductImage
      decorative product={{ ...item, selectedColor: offer?.color, selectedSize: offer?.size }}
      eager={priority} sizes="(max-width:640px) 100vw, 50vw" /></div>;
}

export function CampaignCreative({ campaign, landing = false }) {
  const logo = promotionMedia(campaign.logo);
  const Heading = landing ? "h1" : "h2";
  return <>
    <div className="gd-promo-text">
      <div className="gd-promo-brand">
        {campaign.sponsored && <span>Sponsored</span>}
        {logo && <img alt="" src={logo} referrerPolicy="no-referrer" loading="lazy"
          onError={e => { e.currentTarget.hidden = true; }} />}
        {campaign.brand}
      </div>
      <Heading>{campaign.headline}</Heading>
      {campaign.description && <p>{campaign.description}</p>}
      {!landing && <span className="gd-promo-cta">{campaign.cta || "Shop collection"} <ArrowUpRight aria-hidden size={19}/></span>}
    </div>
    <Artwork key={[campaign.image, campaign.mobileImage].join("|")} campaign={campaign} priority={landing} />
  </>;
}

function Placement({ campaign, placement }) {
  const node = useRef(null);
  const [eventId] = useState(() => globalThis.crypto?.randomUUID?.());
  const sent = useRef(false);
  useEffect(() => {
    if (!eventId || !node.current || !("IntersectionObserver" in window)) return;
    let visible = false;
    function count() {
      if (visible && !sent.current) {
        sent.current = measureCampaign(campaign._id, eventId, "impression", placement);
        if (sent.current) observer.disconnect();
      }
    }
    const observer = new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 0.5);
      count();
    }, { threshold: 0.5 });
    observer.observe(node.current);
    document.addEventListener("visibilitychange", count);
    window.addEventListener("gymdrobe-analytics-ready", count);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", count);
      window.removeEventListener("gymdrobe-analytics-ready", count);
    };
  }, [campaign._id, eventId, placement]);
  return <Link className="gd-promo-card" ref={node} to={"/promotions/" + campaign._id}
    onClick={() => measureCampaign(campaign._id, eventId, "click", placement)}>
    <CampaignCreative campaign={campaign} />
  </Link>;
}

export default function BrandPromotion({ placement, brand, category, q, onLayout }) {
  const query = new URLSearchParams({ placement });
  if (brand) query.set("brand", brand);
  if (category) query.set("category", category);
  if (q) query.set("q", q);
  const path = "?" + query;
  const { campaigns, layout } = usePromotions(path);
  useEffect(() => { onLayout?.(layout); }, [onLayout, layout]);
  if (!campaigns.length) return null;
  if (placement === "home") return campaigns.slice(0, 3).map(campaign =>
    <Placement key={path + campaign._id} campaign={campaign} placement={placement}/>);
  return <section className="gd-promo" data-placement={placement} aria-label="Featured collections">
    {campaigns.slice(0, 1).map(campaign =>
      <Placement key={path + campaign._id} campaign={campaign} placement={placement}/>)}
  </section>;
}
