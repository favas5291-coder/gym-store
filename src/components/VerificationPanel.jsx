import BrandPrice, { useDeadline } from "./BrandPrice.jsx";
import { previewStatus } from "../utils/previewStatus.js";

export default function VerificationPanel({ product, color, onColorChange }) {
  useDeadline(product.previewStatus?.expires);
  useDeadline(product.previewStatus?.retailUntil);
  const { stock, from } = previewStatus(product, color);
  const colors = product.colors || [];
  const sizes = product.sizes || [];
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
          <strong>{product.optionLabels?.size || "Size"}</strong>
          <ul>{sizes.map(size => <li key={size}><b>{size}</b>{from && <span>{previewStatus(product,color,size).label}</span>}</li>)}</ul>
        </div>
      )}
    </section>
  );
}
