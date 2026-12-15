import { inbox } from "./inbox.js";

export function browserReady(channels) {
  return !!(channels?.push && channels.publicKey && window.isSecureContext &&
    window.PushManager && window.Notification && navigator.serviceWorker?.controller);
}

export async function subscription() {
  return (await navigator.serviceWorker?.getRegistration("/"))?.pushManager?.getSubscription();
}

export async function connectBrowser(actor, channels, previous) {
  if (!browserReady(channels) || Notification.permission === "denied") throw Error("Browser blocked");
  // Only called from an explicit customer tap.
  if (Notification.permission !== "granted" && await Notification.requestPermission() !== "granted") throw Error("No permission");
  const key = channels.publicKey.replace(/-/g, "+").replace(/_/g, "/");
  const appKey = Uint8Array.from(atob(key), c => c.charCodeAt(0));
  const worker = await navigator.serviceWorker.getRegistration("/");
  const existing = await worker.pushManager.getSubscription();
  const sub = existing || await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
  try {
    if (!previous) await inbox(actor, "/preferences", "PATCH", { push: true });
    await inbox(actor, "/devices", "POST", { subscription: sub.toJSON() });
  } catch (error) {
    if (!existing) await sub.unsubscribe().catch(() => {});
    if (!previous) await inbox(actor, "/preferences", "PATCH", { push: false }).catch(() => {});
    throw error;
  }
}

export async function disconnectBrowser(actor) {
  const sub = await subscription();
  if (!sub) return;
  // Stop locally even if the server is unreachable. No customer data on the lock screen.
  try { await sub.unsubscribe(); }
  finally { await inbox(actor, "/devices", "DELETE", { endpoint: sub.endpoint }); }
}
