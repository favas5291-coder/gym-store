import "./reviews.css";

export default function BrandReviews({ brand, page, setPage, photos, onPhotos, loading }) {
  if (!brand) return null;
  return (
    <section aria-label="Original brand reviews" className="brand-reviews" aria-busy={loading}>
      <h3>Original brand reviews</h3>
      <p className="muted">Source · {brand.source}</p>
      {brand.link ? <a href={brand.link} target="_blank" rel="noopener noreferrer">
        See reviews at {brand.source} ↗
      </a> : <>
        <p><strong>{brand.rating.toFixed(1)} ★</strong> / 5 · {brand.count} {brand.count === 1 ? "rating" : "ratings"}</p>
        {brand.hasRows && <label>
          <input type="checkbox" checked={photos} disabled={loading}
            onChange={event => onPhotos(event.target.checked)} /> With photos
        </label>}
        {photos && !brand.reviews.length && <p>No brand reviews with photos.</p>}
        {brand.reviews.map(review => (
          <article key={review.id} className="review">
            <strong className="rating-pill">{review.rating} ★</strong>{" "}
            <strong>{review.title}</strong>
            {review.comment && <p>{review.comment}</p>}
            <small>{[review.name, review.verified && "Verified by " + brand.source,
              new Date(review.date).toLocaleDateString("en-IN"), review.size, review.color,
              review.helpful > 0 && review.helpful + " found this helpful"].filter(Boolean).join(" · ")}</small>
            {review.media.map((entry, i) => entry.kind === "photo"
              ? <img key={i} className="review-photo" loading="lazy" alt="Brand review attachment"
                  referrerPolicy="no-referrer" src={entry.url} />
              : <video key={i} controls preload="none" className="review-photo"
                  aria-label="Brand review video" src={entry.url} />)}
          </article>
        ))}
        {page > 1 && <button type="button" className="text-link" disabled={loading}
          onClick={() => setPage(page - 1)}>Previous reviews</button>}
        {brand.more && <button type="button" className="text-link" disabled={loading}
          onClick={() => setPage(page + 1)}>More from {brand.source}</button>}
      </>}
    </section>
  );
}
