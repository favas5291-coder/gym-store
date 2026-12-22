import { Link, useParams } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { CampaignCreative } from "../components/BrandPromotion.jsx";
import { ProductImage, money, productPath } from "../components/StorefrontShared.jsx";
import { orderableOffer } from "../utils/productPurchase.js";
import { brandStorePath, promotionMedia, publicCampaignId } from "../utils/promotions.js";
import usePromotions from "../hooks/usePromotions.js";

function Selection({ product, eager }) {
  const offer = orderableOffer(product);
  if (!offer) return null;
  const selection = { selectedSize: offer.size, selectedColor: offer.color };
  return <Link to={productPath(product.id, selection)} className="gd-promo-item">
    <div><ProductImage product={{ ...product, ...selection }} decorative eager={eager}/></div>
    <h3>{product.name}</h3>
    {offer.color && <span>{offer.color}</span>}
    <strong>{money(offer.price)}</strong>
    <span>View product <ArrowUpRight aria-hidden size={16}/></span>
  </Link>;
}

export default function PromotionPage() {
  const { id } = useParams();
  const valid = publicCampaignId(id);
  const { campaigns, loading, error } = usePromotions(valid ? "/" + id : "");
  if (valid && loading) return <p className="gd-promo-shell" role="status">Loading collection…</p>;
  const campaign = campaigns[0];
  if (!campaign) return <div className="gd-promo-shell">
    <h1>{error ? "We couldn’t load this collection" : "This collection is unavailable"}</h1>
    {error && <button className="button" onClick={() => window.location.reload()}>Try again</button>}
    <Link className="gd-promo-cta" to="/shop">Explore the shop <ArrowUpRight aria-hidden size={18}/></Link>
  </div>;
  const video = promotionMedia(campaign.video);
  return <article className="gd-promo-shell">
    <Link to={brandStorePath(campaign.brand)} className="gd-promo-store-link">
      Explore {campaign.brand} <ArrowUpRight aria-hidden size={18}/>
    </Link>
    <div className="gd-promo-card"><CampaignCreative campaign={campaign} landing /></div>
    <h2>Shop the collection</h2>
    <div className="gd-promo-items">
      {campaign.products.map((product, index) => <Selection key={product.id} product={product} eager={index < 2}/>)}
    </div>
    {video && <video controls playsInline muted preload="none" poster={promotionMedia(campaign.image) || undefined}
      src={video} aria-label={campaign.brand + " collection film"} />}
  </article>;
}
