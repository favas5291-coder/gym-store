import {
  customerHeaders,
  ensureGuestAccess,
  guestAccess,
} from "../utils/guestCheckout.js";
const base = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");
export async function api(path, token, body, method) {
  const r = await fetch(base + "/reminders/" + path, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      ...(["link", "availability"].includes(path)
        ? {}
        : customerHeaders(token)),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    cache: "no-store",
    keepalive: path === "activity",
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.message || "Reminder unavailable.");
  return data;
}
export const prep = async (token) => {
  if (!token) await ensureGuestAccess();
};
const cache = new Map();
function actor(token) {
  return token || guestAccess()?.token || "";
}
export function mark(token, on) {
  cache.set(actor(token), Promise.resolve(on));
}
async function permitted(token) {
  const k = actor(token);
  if (!k) return false;
  if (!cache.has(k))
    cache.set(
      k,
      api("preference", token)
        .then((x) => x.enabled)
        .catch(() => {
          cache.delete(k);
          return false;
        }),
    );
  return cache.get(k);
}
export function selections(cart) {
  return (cart || [])
    .filter((x) => !x.kitGroup && /^[a-f0-9]{24}$/i.test(x._id || x.id))
    .map((x) => ({
      id: x._id || x.id,
      size: x.selectedSize || "",
      colour: x.selectedColor || "",
      quantity: x.quantity || 1,
    }));
}
let queue = Promise.resolve();
export function activity(token, data) {
  const who = actor(token);
  if (!who) return;
  const event =
    globalThis.crypto?.randomUUID?.() ||
    Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  queue = queue
    .catch(() => {})
    .then(async () => {
      if (who !== actor(token) || !(await permitted(token))) return;
      await api("activity", token, { ...data, event });
    })
    .catch(() => {});
}
