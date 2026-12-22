import { useState } from "react";
import { Link } from "react-router-dom";
import { ProductImage } from "./StorefrontShared.jsx";
import { useCatalog } from "../context/CatalogContext.jsx";
import { guideResults } from "../utils/shoppingGuide.js";
import "./GearGuide.css";

export default function GearGuide() {
  const {products, loading, error} = useCatalog();
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const results = guideResults(products, submitted);
  return <section className="gd-guide">
    <h1>Find your gear</h1>
    <p>Tell us what you need, including a colour, size or budget.</p>
    <form onSubmit={e=>{e.preventDefault();setSubmitted(query.trim());}}>
      <input aria-label="Describe your gear" maxLength="140" placeholder="Black tees size M under ₹1,000"
        value={query} onChange={e=>{ setQuery(e.target.value);setSubmitted(""); }} />
      <button type="submit" disabled={!query.trim()}>Find</button>
    </form>
    <div>{["Black T-shirts", "Gym bags under ₹1,000", "Leggings size M"].map(q =>
      <button key={q} type="button" onClick={()=>{setQuery(q);setSubmitted(q);}}>{q}</button>)}</div>
    <p role="status">{loading ? "Checking the catalogue…" : error ? "The catalogue is temporarily unavailable." :
      !submitted ? "Matches come from the current catalogue." :
      !results.length ? "No matching options. Try another colour, size or budget." :
      "Check delivery for your PIN on the product page."}</p>
    {!loading && !error && results.map(({product,offer,href}) =>
      <Link key={product.id} to={href}>
        <ProductImage decorative product={{...product,selectedColor:offer.color,selectedSize:offer.size}} sizes="72px" />
        <span>{product.brand}<strong>{product.name}</strong>
          {[offer.color, offer.size].filter(Boolean).join(" · ")}</span>
        <b>₹{offer.price.toLocaleString("en-IN")}</b>
      </Link>)}
  </section>;
}
