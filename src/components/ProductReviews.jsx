import { useEffect, useState } from "react";

import { useAuth } from "../context/AuthContext.jsx";
import { useStore } from "../context/StoreContext.jsx";

import BrandReviews from "./BrandReviews.jsx";

import {
  updateProductReviews,
} from "../utils/reviews.js";

import useProductReviews from "../hooks/useProductReviews.js";

import {
  getReviews, reviewAction, reviewPhoto,
  saveReview,
  deleteReview,
} from "../services/reviewApi.js";

export default function ProductReviews({ product, loadReviews = true }) {
  const productId = product?.id || product?._id;

  if (!productId) {
    return null;
  }

  return (
    <ReviewPanel
      loadReviews={loadReviews}
      key={String(productId)}
      product={product}
      productId={productId}
    />
  );
}

function ReviewPanel({ product, productId, loadReviews }) {
  const { user, token } = useAuth();
  const { notify } = useStore();

  const {
    reviews,
    rating,
    count,
  } = useProductReviews(product);

  const [sort, setSort] = useState("newest");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState(false);

  const [form, setForm] = useState({
    rating: "5",
    comment: "",
  });

  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const [brand, setBrand] = useState(null);
  const [page, setPage] = useState(1);
  const [photos, setPhotos] = useState(false);
  const [ownId, setOwnId] = useState(null);
  const [votes, setVotes] = useState([]);
  const owns = review => !!token && review.id === ownId;
  const ownReview = reviews.find(owns);

  const disabled =
    loading || busy || Boolean(loadError);

  const shown = reviews
    .filter(
      (review) =>
        !filter || (filter === "photos" ? review.hasPhoto :
        Number(review.rating) === Number(filter)),
    )
    .sort((a, b) => {
      if (sort === "highest") {
        return Number(b.rating) - Number(a.rating);
      }

      if (sort === "lowest") {
        return Number(a.rating) - Number(b.rating);
      }

      return String(
        b.createdAt || "",
      ).localeCompare(
        String(a.createdAt || ""),
      );
    });

  useEffect(() => {
    if (!loadReviews) return;
    const controller = new AbortController();

    setLoading(true);
    setLoadError("");

    getReviews(productId, controller.signal, token, page, photos)
      .then((data) => {
        if (!controller.signal.aborted) {
          setBrand(data.brand || null);
          setOwnId(data.ownReviewId || null);
          setVotes(data.helpfulIds || []);
          updateProductReviews(
            productId,
            data.reviews,
          );
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLoadError(
            err.message || "Unable to load reviews.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [productId, attempt, loadReviews, token, page, photos]);

  useEffect(() => {
    setEditing(false);
    setForm({
      rating: "5",
      comment: "",
    });
    setError("");

    setOwnId(null);
    setVotes([]);
  }, [token]);

  function startEditing(review) {
    setEditing(true);
    setError("");

    setForm({
      rating: String(review.rating),
      comment: review.comment,
      fit: review.fit, comfort: review.comfort, quality: review.quality, value: review.value,
    });

    document
      .getElementById("review-comment")
      ?.focus();
  }

  function cancelEditing() {
    setEditing(false);
    setError("");
    setForm({
      rating: "5",
      comment: "",
    });
  }

  async function submit(event) {
    event.preventDefault();

    if (disabled) {
      return;
    }

    if (!user || !token) {
      setError(
        "Please sign in to write a review.",
      );
      return;
    }

    const score = Number(form.rating);
    const comment = form.comment.trim();

    if (
      !Number.isInteger(score) ||
      score < 1 ||
      score > 5 ||
      comment.length < 5 ||
      comment.length > 1500
    ) {
      setError(
        "Choose a rating and write a review of 5–1500 characters.",
      );
      return;
    }

    setBusy(true);
    setError("");

    try {
      const data = await saveReview(
        productId,
        token,
        {
          rating: score, comment, fit: form.fit, photo: form.photo,
          comfort: Number(form.comfort) || undefined,
          quality: Number(form.quality) || undefined,
          value: Number(form.value) || undefined,
        },
      );

      if (!data.review) {
        throw new Error(
          "The server did not return your saved review. Please reload the reviews.",
        );
      }

      setOwnId(data.review.id);
      updateProductReviews(productId, [data.review, ...reviews.filter(review => review.id !== data.review.id)]);

      setForm({
        rating: "5",
        comment: "",
      });
      setEditing(false);

      notify("Your review was saved.");
    } catch (err) {
      setError(
        err.message || "Unable to save your review.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function removeReview(review) {
    if (!owns(review) || disabled || !token) {
      return;
    }

    setBusy(true);
    setError("");

    try {
      await deleteReview(productId, token);

      updateProductReviews(
        productId,
        reviews.filter(
          (item) => item.id !== review.id,
        ),
      );

      setEditing(false);
      setForm({
        rating: "5",
        comment: "",
      });

      notify("Your review was removed.");
    } catch (err) {
      setError(
        err.message || "Unable to remove your review.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function reactToReview(id, action) {
    if (!token) return notify("Sign in to vote or report a review.");
    if (busy) return;
    setBusy(true);
    try {
      const data = await reviewAction(productId, id, token, action);
      if (action === "report") return notify("Thanks. Our team can now review this report.");
      setVotes(action === "undo" ? votes.filter(v => v !== id) : [...votes, id]);
      updateProductReviews(productId, reviews.map(review =>
        review.id === id ? { ...review, helpful: data.helpful } : review));
    } catch {
      notify("Unable to send your feedback. Please try again.", "warning");
    } finally { setBusy(false); }
  }

  function attachPhoto(event) {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > 650000 || !["image/jpeg", "image/webp", "image/png"].includes(file.type)) {
      setError("Choose a JPEG, PNG or WebP under 650 KB.");
      event.target.value = "";
      setForm(current => ({ ...current, photo: undefined }));
      return;
    }
    setBusy(true);
    setError("");
    const reader = new FileReader();
    reader.onload = () => setForm(current => ({ ...current, photo: reader.result }));
    reader.onerror = () => setError("Unable to read the photo.");
    reader.onloadend = () => setBusy(false);
    reader.readAsDataURL(file);
  }

  return (
    <section
      id="product-reviews"
      className="reviews-section"
      aria-labelledby="product-reviews-title"
    >
      <h2 id="product-reviews-title">
        RATINGS & REVIEWS
      </h2>

      <BrandReviews brand={brand} loading={loading} page={page} setPage={setPage}
        photos={photos} onPhotos={value => { setPage(1); setPhotos(value); }} />
      <h3>GymDrobe reviews</h3>
      <div className="review-layout">
        <div>
          <div className="review-score">
            <strong>
              {count ? rating : "—"}
              <span aria-hidden="true"> ★</span>
            </strong>

            <p>
              {count}{" "}
              {count === 1 ? "review" : "reviews"}
            </p>
          </div>

          {count > 0 && [5, 4, 3, 2, 1].map((stars) => {
            const total = reviews.filter(
              (review) =>
                Number(review.rating) === stars,
            ).length;

            return (
              <div
                className="rating-bar"
                key={stars}
              >
                <span>{stars} ★</span>

                <progress
                  aria-label={`${stars}-star reviews`}
                  max={Math.max(1, count)}
                  value={total}
                />

                <small>{total}</small>
              </div>
            );
          })}

          {!product.catalogueOnly && <details className="review-compose" open={editing ? true : undefined}>
          <summary>{editing ? "Edit your review" : "Write a review"}</summary>
          <form
            className="review-form"
            onSubmit={submit}
          >
            <h3>
              {editing
                ? "Edit your review"
                : "Share your experience"}
            </h3>

            <p className="muted">
              {user
                ? `Reviewing as ${user.name || "Customer"}. One review per account and product.`
                : "Sign in to share your experience."}
            </p>

            <p className="muted">
              Available after delivery. Your first name, purchased size and colour will appear with your review.
            </p>

            {ownReview && !editing ? (
              <>
                <p className="muted">
                  You have already reviewed this
                  product.
                </p>

                <button
                  type="button"
                  className="button"
                  disabled={disabled}
                  onClick={() =>
                    startEditing(ownReview)
                  }
                >
                  Edit your review
                </button>
              </>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="review-rating">
                    Your rating
                  </label>

                  <select
                    id="review-rating"
                    value={form.rating}
                    disabled={busy || !token}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        rating: event.target.value,
                      })
                    }
                  >
                    {[5, 4, 3, 2, 1].map(
                      (stars) => (
                        <option
                          key={stars}
                          value={stars}
                        >
                          {stars}{" "}
                          {stars === 1
                            ? "star"
                            : "stars"}
                        </option>
                      ),
                    )}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="review-comment">
                    Your review
                  </label>

                  <textarea
                    id="review-comment"
                    required
                    minLength={5}
                    maxLength={1500}
                    rows={4}
                    value={form.comment}
                    disabled={busy || !token}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        comment: event.target.value,
                      })
                    }
                  />
                </div>

                <details className="review-extras">
                  <summary>Fit, quality &amp; photo (optional)</summary>
                  {Object.entries({fit: "Fit", comfort: "Comfort", quality: "Quality", value: "Value for money"}).map(([key,label]) =>
                    <label key={key}>{label}
                      <select disabled={busy || !token} value={form[key] || ""}
                        onChange={e => setForm({ ...form, [key]: e.target.value })}>
                        <option value="">Skip</option>
                        {(key === "fit" ? ["Small","True to size","Large"] : [5,4,3,2,1]).map(value =>
                          <option key={value} value={value}>{value}{key !== "fit" && " / 5"}</option>)}
                      </select>
                    </label>)}
                  <label>Add a product photo under 650 KB
                    <input type="file" disabled={busy || !token} accept="image/png,image/jpeg,image/webp" onChange={attachPhoto} />
                  </label>
                  <small>Use your own photo without personal information.</small>
                  {editing && ownReview?.hasPhoto &&
                    <button type="button" className="text-link" onClick={() => setForm({...form, photo:""})}>
                      {form.photo === "" ? "Photo will be removed" : "Remove photo"}
                    </button>}
                </details>
                <button
                  type="submit"
                  className="button"
                  disabled={disabled || !token}
                >
                  {busy
                    ? "Saving…"
                    : editing
                      ? "Save review changes"
                      : "Submit review"}
                </button>

                {editing && (
                  <button
                    type="button"
                    className="text-link"
                    disabled={busy}
                    onClick={cancelEditing}
                  >
                    Cancel editing
                  </button>
                )}
              </>
            )}

            {error && (
              <p
                role="alert"
                className="field-error"
              >
                {error}
              </p>
            )}
          </form>
          </details>}
        </div>

        <div>
          {count > 0 && <div className="browse-controls">
            <label>
              Sort reviews{" "}
              <select
                value={sort}
                onChange={(event) =>
                  setSort(event.target.value)
                }
              >
                <option value="newest">
                  Newest first
                </option>

                <option value="highest">
                  Highest rating
                </option>

                <option value="lowest">
                  Lowest rating
                </option>
              </select>
            </label>

            <label>
              Filter rating{" "}
              <select
                value={filter}
                onChange={(event) =>
                  setFilter(event.target.value)
                }
              >
                <option value="">
                  All ratings
                </option>

                <option value="photos">With photos</option>
                {[5, 4, 3, 2, 1].map((stars) => (
                  <option
                    key={stars}
                    value={stars}
                  >
                    {stars}{" "}
                    {stars === 1
                      ? "star"
                      : "stars"}
                  </option>
                ))}
              </select>
            </label>
          </div>}

          {loading && (
            <p role="status">
              Loading reviews…
            </p>
          )}

          {loadError && (
            <div
              role="alert"
              className="field-error"
            >
              <p>{loadError}</p>

              <button
                type="button"
                className="text-link"
                onClick={() =>
                  setAttempt(
                    (value) => value + 1,
                  )
                }
              >
                Retry loading reviews
              </button>
            </div>
          )}

          {shown.map((review, index) => {
            const id = String(
              review.id || index,
            );

            const helpful = votes.includes(id);

            const hasDate =
              review.createdAt &&
              !Number.isNaN(
                Date.parse(review.createdAt),
              );

            return (
              <article
                className="review"
                key={id}
              >
                <strong className="rating-pill">
                  {review.rating} ★
                </strong>

                <p>{review.comment}</p>
                {review.hasPhoto && <img className="review-photo" loading="lazy" alt="Customer product photo"
                  src={reviewPhoto(productId, review.id)} />}
                <p>{[review.color, review.size, review.fit && "Fit · " + review.fit,
                  review.comfort && "Comfort " + review.comfort + "/5",
                  review.quality && "Quality " + review.quality + "/5",
                  review.value && "Value " + review.value + "/5"].filter(Boolean).join(" · ")}</p>

                <small>
                  {review.name}

                  {review.verified === true &&
                    " · Verified GymDrobe purchase"}

                  {hasDate &&
                    ` · ${new Date(
                      review.createdAt,
                    ).toLocaleDateString("en-IN")}`}
                </small>

                <div className="bag-links">
                  {!owns(review) && <>
                    <button type="button" className="text-link" aria-pressed={helpful} disabled={disabled}
                      onClick={() => reactToReview(id, helpful ? "undo" : "helpful")}>
                      {helpful ? "Helpful ✓" : "Helpful?"} ({review.helpful || 0})
                    </button>
                    <button type="button" className="text-link" disabled={disabled}
                      onClick={() => reactToReview(id, "report")}>Report</button>
                  </>}

                  {owns(review) && (
                    <>
                      <button
                        type="button"
                        className="text-link"
                        disabled={disabled}
                        onClick={() =>
                          startEditing(review)
                        }
                      >
                        Edit your review
                      </button>

                      <button
                        type="button"
                        className="text-link"
                        disabled={disabled}
                        onClick={() =>
                          removeReview(review)
                        }
                      >
                        Delete your review
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}

          {!shown.length &&
            !loading &&
            !loadError && (
              <p className="muted">
                {filter
                  ? "No reviews match this filter."
                  : "No GymDrobe reviews yet."}
              </p>
            )}
        </div>
      </div>
    </section>
  );
}
