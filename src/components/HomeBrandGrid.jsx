import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { brandLogoUrl, getBrandLogos } from "../services/productApi.js";
import { brandFilterPath, catalogueBrands } from "../utils/brandIdentity.js";
import BrandPill from "./BrandPill.jsx";

export default function HomeBrandGrid({ products }) {
  const section = useRef(null);
  const [directory, setDirectory] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    const load = () => getBrandLogos({signal:controller.signal}).then(rows => {
      if (rows.length) setDirectory([...rows].sort((a,b) =>
        Number(Boolean(b.logoPath)) - Number(Boolean(a.logoPath)) || (b.available || 0) - (a.available || 0)));
    }).catch(() => { /* Keep catalogue names if artwork is offline. */ });
    const observer = window.IntersectionObserver && new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {observer.disconnect(); load();}
    },{rootMargin:"300px"});
    if (observer) observer.observe(section.current);
    else load();
    return () => { controller.abort(); observer?.disconnect(); };
  }, []);
  const brands = directory || catalogueBrands(products);
  return <section ref={section} className="gm-section gd-brand-section" aria-label="Shop by brand">
    <div><h2>Shop by brand</h2><Link to="/brands">View all <ArrowRight size={16} aria-hidden /></Link></div>
    <nav aria-label="Featured brands">
      {brands.slice(0,6).map(brand => <Link key={brand.key} to={brandFilterPath(brand.name)}>
        <BrandPill name={brand.name} logo={brand.logoPath && brandLogoUrl(brand.logoPath)} />
      </Link>)}
    </nav>
  </section>;
}
