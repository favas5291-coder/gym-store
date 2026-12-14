import { useState } from "react";
import { brandBackdrop } from "../utils/brandIdentity.js";
import "./BrandPill.css";

function inspect(image) {
  try {
    // Only inspect a tiny sample of approved artwork. The original image
    // is always rendered unchanged and never cropped or colour-adjusted.
    const context = document.createElement("canvas").getContext("2d");
    context.drawImage(image, 0, 0, 64, 32);
    return brandBackdrop(context.getImageData(0, 0, 64, 32).data);
  } catch { return "text"; }
}

export default function BrandPill({ name, logo }) {
  const [art, setArt] = useState(null);
  const backdrop = logo && art?.src === logo ? art.tone : "text";
  return <span className="gd-brand-pill" data-backdrop={backdrop}>
    {logo && <img src={logo} alt={name} crossOrigin="anonymous" width="144" height="54"
      loading="lazy" decoding="async" onLoad={event => setArt({src:logo, tone:inspect(event.currentTarget)})}
      onError={() => setArt({src:logo, tone:"text"})} />}
    {backdrop === "text" && <span style={{"--brand-name-size": Math.min(16, 138 / Math.max(1,name.length)) + "cqi"}}>{name}</span>}
  </span>;
}
