import { useState } from "react";
import "./BrandPill.css";

export default function BrandPill({ name, logo }) {
  const [failed, setFailed] = useState("");
  return <span className="gd-brand-pill">{logo && failed !== logo
    ? <img src={logo} alt={name} width="104" height="32" decoding="async" onError={() => setFailed(logo)} />
    : <span>{name}</span>}</span>;
}
