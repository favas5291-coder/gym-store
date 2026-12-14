const API_URL = (
  import.meta.env.VITE_API_URL ||
  "http://localhost:5000/api"
).replace(/\/+$/, "");

async function request(
  productId,
  {
    token,
    method = "GET",
    body,
    signal,
    suffix = "",
  } = {},
) {
  const response = await fetch(
    `${API_URL}/products/${encodeURIComponent(productId)}/reviews${suffix}`,
    {
      method,
      signal,

      headers: {
        // Public review reads are simple cross-origin GETs. A JSON content
        // type without a body would add an unnecessary OPTIONS round trip.
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token
          ? {
              Authorization: `Bearer ${token}`,
            }
          : {}),
      },

      ...(body !== undefined
        ? {
            body: JSON.stringify(body),
          }
        : {}),
    },
  );

  const data = await response
    .json()
    .catch(() => ({}));

  if (!response.ok) {
    const error = new Error(
      data.message ||
        "Unable to complete the review request. Please try again.",
    );

    error.status = response.status;
    throw error;
  }

  return data;
}

export async function getReviews(productId, signal, token, page = 1, photos = false) {
  const query = new URLSearchParams();
  if (page > 1) query.set("brandPage", String(page));
  if (photos) query.set("photos", "1");
  if (token) query.set("mine", "1");
  const suffix = query.size ? "?" + query : "";
  try {
    return await request(productId, { signal, token, suffix });
  } catch (error) {
    if (token && [401, 403].includes(error.status))
      return getReviews(productId, signal, null, page, photos);
    throw error;
  }
}

export function saveReview(
  productId,
  token,
  body,
) {
  return request(productId, {
    token,
    method: "PUT",
    body,
  });
}

export function deleteReview(productId, token) {
  return request(productId, {
    token,
    method: "DELETE",
  });
}

export function reviewAction(productId, reviewId, token, action) {
  return request(productId, { token, method: "POST",
    suffix: "/" + encodeURIComponent(reviewId), body: { action } });
}

export function reviewPhoto(productId, reviewId) {
  return API_URL + "/products/" + encodeURIComponent(productId)
    + "/reviews/" + encodeURIComponent(reviewId) + "/photo";
}
