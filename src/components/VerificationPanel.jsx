import { useDeadline } from "./BrandPrice.jsx";
import { previewStatus } from "../utils/previewStatus.js";

export default function VerificationPanel({ product, color, onColorChange }) {
  useDeadline(product.previewStatus?.expires);
  useDeadline(product.previewStatus?.estimateUntil);
  const { estimate, from, label, stock, matches, allSold } = previewStatus(product, color);
  const colors = product.colors || [];
  const sizes = product.sizes || [];
  return (
    <section className="gd-verification" aria-label="Product preview">
      <div role="status">
        <h2>{label}</h2>
        {(!allSold || estimate != null) && <strong>{allSold ? "Out of stock" : stock}</strong>}
        <p>{allSold
          ? "We’ll check for restocks automatically."
          : "Ordering opens on GymDrobe after price and stock checks pass."}</p>
      </div>
      {!!colors.length && (
        <label>{product.optionLabels?.color || "Colour"}
          <select value={color || ""} onChange={event => onColorChange(event.target.value)}>
            {!color && <option value="">Choose a colour</option>}
            {colors.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
      )}
      {!!sizes.length && (
        <div>
          <strong>{product.optionLabels?.size || "Size"} availability at the brand</strong>
          <ul>
            {sizes.map(size => {
              const option = matches.find(v => v.size === size && (!colors.length || v.color === color));
              const state = option?.state;
              const optionPrice = previewStatus(product, color, size).estimate;
              return <li key={size} data-state={state}>
                <b>{size}</b>{state === "available" ? "In stock" : state === "sold" ? "Sold out" : state === "preorder" ? "Preorder" : state === "backorder" ? "Backorder" : "Checking"}
                {optionPrice != null && from && <span>Est. ₹{optionPrice.toLocaleString("en-IN")}</span>}
              </li>;
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
