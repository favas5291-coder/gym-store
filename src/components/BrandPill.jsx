import { useState } from "react";
import "./BrandPill.css";

export default function BrandPill({ name, logo }) {
  const label = name.toUpperCase() === name && name.includes(" ")
    ? name.toLowerCase().replace(/\b\p{L}/gu, c => c.toUpperCase()) : name;
  const [failed, setFailed] = useState("");
  return <span className="gd-brand-pill">{logo && failed !== logo
    ? <img src={logo} alt={label} width="104" height="32" decoding="async" onError={() => setFailed(logo)} />
    : <span>{label}</span>}</span>;
}
