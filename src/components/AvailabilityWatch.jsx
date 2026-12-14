import { Link } from "react-router-dom";
import { useShoppingTools } from "../context/ShoppingToolsContext.jsx";
import { soldSizes, watchKey } from "../utils/availabilityWatch.js";
import { useDeadline } from "./BrandPrice.jsx";
import "./AvailabilityWatch.css";

export default function AvailabilityWatch({ product, color }) {
  useDeadline(product.previewStatus?.expires);
  const { alerts, toggleAlert } = useShoppingTools();
  const id = String(product.id ?? product._id);
  const existing = alerts.filter(a => a.id === id && a.color === (color || ""));
  const sizes = [...new Set([...soldSizes(product, color), ...existing.map(a => a.size)])];
  if (!sizes.length) return null;
  return (
    <details className="gd-stock-alert">
      <summary>Notify me when available{existing.length ? " (" + existing.length + ")" : ""}</summary>
      <p>Choose a sold-out option{color ? " in " + color : ""}. Alerts appear while you browse GymDrobe on this device. Tap again to stop.</p>
      <div>
        {sizes.map(size => {
          const watch = { id, name: product.name, color: color || "", size };
          const saved = existing.some(a => watchKey(a) === watchKey(watch));
          return <button key={size} type="button" aria-pressed={saved}
            onClick={() => toggleAlert(watch)}>
            {saved ? "✓ " : ""}{size || color || "This item"}
          </button>;
        })}
      </div>
      <Link to="/notifications">Manage stock alerts</Link>
    </details>
  );
}
