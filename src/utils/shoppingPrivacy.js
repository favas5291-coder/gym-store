import {customerHeaders} from "./guestCheckout.js";
const source = import.meta.env || {};
const base = (source.VITE_API_URL || "/api").replace(/\/$/, "") + "/marketing";
export const insightsConfigured = source.VITE_SHOPPING_INSIGHTS_ENABLED === "true";
export const advertisingConfigured = source.VITE_META_CHOICES_ENABLED === "true";
const policy = "shopping-insights-v1";
let active = null;
const paused = new Map();

export function privacyScope(account, auth) {
  if ((!account && auth) || (account?.role && !["user","customer"].includes(account.role))) return null;
  return { key: "gymdrobe.shopping-privacy.v1." + (account?.id || account?._id || "guest"), auth };
}
let frame, frameReady;
function stopPixel() { frame?.remove(); frame = null; frameReady = null; }
export function bindPrivacy(scope) {
  if (active?.key !== scope?.key) stopPixel();
  active = scope;
  if (scope?.auth) {
    const guest = privacyScope(null, null);
    const previous = readChoices(guest);
    if (!previous.pending && (previous.analytics || previous.advertising)) {
      // On a shared phone the next guest must make their own choice.
      saveChoices(guest, false, false).catch(() => {});
    }
  }
}
if (advertisingConfigured && typeof window !== "undefined") {
  window.addEventListener("storage", () => { if (!active || !readChoices(active).advertising) stopPixel(); });
}

export function readChoices(scope) {
  if (paused.has(scope.key)) return paused.get(scope.key);
  try { return JSON.parse(localStorage.getItem(scope.key)) || {}; } catch { return {}; }
}
function persist(scope, changes) {
  const value = { ...readChoices(scope), ...changes };
  try {
    localStorage.setItem(scope.key, JSON.stringify(value));
    paused.delete(scope.key);
  } catch (error) {
    paused.set(scope.key, { ...value, analytics:false, advertising:false, pending:true });
    window.dispatchEvent(new Event("gymdrobe-privacy-change"));
    throw error;
  }
  window.dispatchEvent(new Event("gymdrobe-privacy-change"));
  return value;
}
async function api(scope, path, method, body, headers = {}) {
  const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...headers,
    ...(scope.auth && path.startsWith("/shopping-insights") ? {Authorization:"Bearer "+scope.auth} : {}) },
    body: body === undefined ? undefined : JSON.stringify(body), credentials:"omit", cache:"no-store", signal:AbortSignal.timeout(8000) });
  const data = await response.json();
  if (!response.ok || !data.success) throw Error(data.message || "Could not update your preferences.");
  return data;
}
export async function saveChoices(scope, analytics, ads) {
  if (!scope) throw Error("Wait for your account to finish loading.");
  const previous = readChoices(scope);
  // Disable delivery immediately, including during a failed or offline withdrawal.
  stopPixel();
  const intent = crypto.randomUUID();
  const token = previous.insightsToken || (analytics && insightsConfigured ? crypto.randomUUID() : null);
  const state = persist(scope,{intent,analytics:false,advertising:false,pending:true,insightsToken:token,
    requestedAnalytics:analytics,requestedAds:ads,policy,changedAt:new Date().toISOString()});
  const current = () => readChoices(scope).intent === intent;
  if (insightsConfigured && token) {
    const headers = {"X-GymDrobe-Insights":token};
    if (analytics) {
      const {result} = await api(scope,"/shopping-insights/consent","PUT",{policy},headers);
      if (!current()) return;
      persist(scope,{expiresAt:result.expiresAt});
    } else {
      await api(scope,"/shopping-insights/consent","DELETE",undefined,headers);
      if (!current()) return;
      persist(scope,{insightsToken:null,expiresAt:null});
    }
  }
  if (advertisingConfigured && (ads || state.adToken)) {
    const headers = state.adToken ? {"X-GymDrobe-Marketing":state.adToken} : {};
    const saved = await api(scope,"/preferences","PUT",{advertising:ads,matching:false,
      ...(ads && state.adVersion ? {version:state.adVersion} : {})},headers);
    if (!current()) {
      if (saved.token) await api(scope,"/preferences","PUT",{advertising:false,matching:false},{"X-GymDrobe-Marketing":saved.token});
      return;
    }
    persist(scope,{adToken:saved.token || state.adToken,adVersion:saved.preference.version,adExpires:saved.preference.expiresAt});
  }
  if (!current()) return;
  persist(scope,{analytics,advertising:ads,pending:false});
}
const metaNames = { checkout_started:"InitiateCheckout", search_submitted:"Search", product_viewed:"ViewContent", wishlist_added:"AddToWishlist", cart_added:"AddToCart" };
async function reportAdvertising(scope, choice, name, fields, variant, actionId) {
  const eventName = metaNames[name];
  if (eventName === "Search" && variant.safeCatalogueTerm !== true) return;
  if (!advertisingConfigured || !choice.advertising || !choice.adToken ||
      !(Date.parse(choice.adExpires) > Date.now()) || !eventName || (!["Search","InitiateCheckout"].includes(eventName) && !fields.product)) return;
  const headers = {"X-GymDrobe-Marketing":choice.adToken};
  const pathname = location.pathname;
  const publicPath = /^\/(?:shop|cart|wishlist|offers|checkout)?$/.test(pathname) || /^\/product\/[a-f0-9]{24}$/.test(pathname);
  const sourcePath = eventName === "Search" || !publicPath ? "/shop" : pathname;
  const body = {eventName,actionId,sourcePath};
  if (fields.product) body.items = [{id:fields.product,quantity:variant.quantity || 1,
    selectedColor:variant.color || null,selectedSize:variant.size || null}];
  if (eventName === "InitiateCheckout") {
    if (!variant.items?.length) return;
    body.items = variant.items.map(item => ({id:item.id,quantity:item.quantity,
      selectedColor:item.selectedColor || null,selectedSize:item.selectedSize || null,
      ...(item.kitGroup && {kitGroup:item.kitGroup})}));
    body.deliveryMethod = variant.deliveryMethod;
    body.paymentMethod = variant.paymentMethod;
    body.coupon = variant.coupon;
  }
  // The API derives eligibility, catalogue IDs, money and the shared Pixel/CAPI event ID.
  const prepared = await api(scope,"/events","POST",body,headers);
  if (prepared.receipt) await deliverReceipt(scope,choice,prepared.receipt);
}
async function deliverReceipt(scope,choice,receipt) {
  const permitted = () => active?.key === scope.key && readChoices(scope).intent === choice.intent &&
    readChoices(scope).advertising && !readChoices(scope).pending;
  if (!permitted()) return;
  const config = await api(scope,"/config","GET");
  const policy = config.configuration || config.config || config;
  if (!permitted() || !policy.pixelEnabled || policy.testMode || !policy.allowedEvents?.includes(receipt.eventName)) return;
  if (!frame) {
    frame = document.createElement("iframe"); frame.hidden = true; frame.title = "Shopping measurement";
    frame.setAttribute("sandbox","allow-scripts"); frame.referrerPolicy = "no-referrer"; frame.src = "/shopping-measurement.html";
    frameReady = new Promise(resolve => frame.addEventListener("load",resolve,{once:true}));
    document.body.appendChild(frame);
  }
  await frameReady;
  if (frame && permitted()) frame.contentWindow.postMessage({dataset:policy.datasetId,receipt},"*");
}
let sessionKey, session;
export function shoppingAction(name, fields = {}, variant = {}) {
  if ((!insightsConfigured && !advertisingConfigured) || !active) return;
  const scope = active;
  const choice = readChoices(scope);
  if (choice.pending || (!choice.analytics && !choice.advertising)) return;
  const action = crypto.randomUUID();
  reportAdvertising(scope,choice,name,fields,variant,action).catch(()=>{});
  if (!insightsConfigured || !choice.analytics || !choice.insightsToken || !(Date.parse(choice.expiresAt) > Date.now())) return;
  if (sessionKey !== choice.insightsToken) { sessionKey = choice.insightsToken; session = crypto.randomUUID(); }
  const body = {action,name,session,...fields};
  const headers = {"X-GymDrobe-Insights":choice.insightsToken};
  api(scope,"/shopping-insights/events","POST",body,headers).catch(() => {
    // One bounded retry using the same action ID and a freshly checked choice.
    const latest = readChoices(scope);
    if (scope === active && latest.intent === choice.intent && latest.analytics && !latest.pending)
      api(scope,"/shopping-insights/events","POST",body,headers).catch(()=>{});
  });
}

export function checkoutAdvertisingHeaders(accountToken) {
  if (!advertisingConfigured || !active || (active.auth || null) !== (accountToken || null)) return {};
  const choice = readChoices(active);
  return !choice.pending && choice.advertising && choice.adToken && Date.parse(choice.adExpires) > Date.now()
    ? {"X-GymDrobe-Marketing":choice.adToken} : {};
}

export async function reportVerifiedPaymentStep(orderId, token) {
  const scope = active, headers = checkoutAdvertisingHeaders(token);
  if (!scope || !orderId || !headers["X-GymDrobe-Marketing"]) return;
  const choice = readChoices(scope);
  // Only called after the provider callback has been verified by GymDrobe.
  // The API validates ownership and uses one stable event ID per order.
  const prepared = await api(scope, "/events", "POST", {
    eventName:"AddPaymentInfo", sourcePath:"/checkout", orderId, actionId:crypto.randomUUID(),
  }, { ...customerHeaders(token), ...headers });
  if (prepared.receipt) await deliverReceipt(scope, choice, prepared.receipt);
}

export async function reportOrderReceipts(orderId, token) {
  const scope = active, headers = checkoutAdvertisingHeaders(token);
  if (!scope || !orderId || !headers["X-GymDrobe-Marketing"]) return;
  const choice = readChoices(scope);
  const access = { ...customerHeaders(token), ...headers };
  const result = await api(scope,"/orders/"+encodeURIComponent(orderId)+"/events","GET",undefined,access);
  for (const receipt of result.receipts || []) await deliverReceipt(scope,choice,receipt);
}
