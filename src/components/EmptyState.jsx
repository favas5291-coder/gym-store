import { Link } from "react-router-dom";
export default function EmptyState({
  title,
  children,
  actions,
  to = "/shop",
  label = "Explore the collection",
}) {
  return (
    <div className="empty-state">
      <span className="empty-mark" aria-hidden="true">
        GD
      </span>
      <h1>{title}</h1>
      <p>{children}</p>
      {actions}
      <Link className="button" to={to}>
        {label}
      </Link>
    </div>
  );
}