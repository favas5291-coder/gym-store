import { guestAccess, ensureGuestAccess } from "../utils/guestCheckout.js";

const base = String(import.meta.env?.VITE_API_URL || "http://localhost:5000/api").trim().replace(/\/+$/, "") + "/messages";
export const changed = "gymdrobe-inbox-changed";
export const owner = token => token || guestAccess()?.token || "";

export function safeDestination(url) {
  if (url === "/admin/operations") return url;
  return typeof url === "string" && /^\/(?:orders(?:\/[a-z0-9_-]+(?:\/(?:track|return|receipt))?)?|cart|notifications|product\/[a-f0-9]{24}(?:\?[^#\\\s]*)?)$/i.test(url)
    ? url : "/notifications";
}

export async function inbox(actor, path = "", method = "GET", body, request = fetch) {
  if (!actor) throw new Error("Missing session");
  const guest = /^gco_[a-f0-9]{64}$/.test(actor);
  const response = await request(base + path, {
    method, cache: "no-store", signal: AbortSignal.timeout(10000),
    headers: {
      ...(guest ? { "X-GymDrobe-Guest": actor } : { Authorization: "Bearer " + actor }),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok || data.success === false) throw new Error("Inbox request failed");
  return data;
}

export const startGuest = async () => (await ensureGuestAccess()).token;

// Only coalesce concurrent UI reads. Never persist credentials, messages or preferences here.
const pending = new Map();
export function summary(actor) {
  if (!pending.has(actor)) {
    const promise = inbox(actor, "?summary=1").then(({ unread, preferences, channels }) => {
      if (!preferences) throw new Error("Inbox unavailable");
      return { unread, preferences, channels };
    }).finally(() => {
      if (pending.get(actor) === promise) pending.delete(actor);
    });
    pending.set(actor, promise);
  }
  return pending.get(actor);
}

export function invalidate(actor) {
  pending.delete(actor);
  window.dispatchEvent(new Event(changed));
}

export function cartIds(rows) {
  return Array.from(new Set(rows.map(item => item._id || item.id)
    .filter(id => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id))));
}
let cartRequest = Promise.resolve();
export function syncCart(token, rows) {
  const actor = owner(token);
  if (!actor) return;
  const productIds = cartIds(rows);
  cartRequest = cartRequest.then(async () => {
    if (actor !== owner(token) || !(await summary(actor)).preferences.cart) return;
    await inbox(actor, "/cart", "POST", { productIds });
  }).catch(() => {}); // An optional reminder must never interrupt cart changes.
}
