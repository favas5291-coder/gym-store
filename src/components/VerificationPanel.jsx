import BrandPrice, { useDeadline } from "./BrandPrice.jsx";
import { previewStatus } from "../utils/previewStatus.js";

export default function VerificationPanel({ product, color, onColorChange, children }) {
  useDeadline(product.previewStatus?.expires);
  useDeadline(product.previewStatus?.retailUntil);
  const { stock, from, matches } = previewStatus(product, color);
  const colors = product.colors || [];
  // This is a read-only catalogue. Never turn supplier availability into a
  // selectable purchase option or infer a sellout from missing evidence.
  const sizes = (product.sizes || []).filter(size =>
    !matches.length || matches.some(option => option.size === size),
  );
  return (
    <section className="gd-verification" aria-label="Product availability">
      <div role="status">
        <h2><BrandPrice product={product} color={color} detail /></h2>
        {stock && <p>{stock}</p>}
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
          <strong>{product.optionLabels?.size || "Size"} availability</strong>
          <ul className="gd-preview-options">{sizes.map(size => {
            const option = previewStatus(product, color, size);
            return (
              <li key={size} data-state={option.sold ? "sold" : "restricted"}>
                <b>{size}</b>
                {from && option.price != null && <span>{option.label}</span>}
                <span>{option.sold ? "Out of stock" : "Unavailable"}</span>
              </li>
            );
          })}</ul>
        </div>
      )}
      {children}
    </section>
  );
}
