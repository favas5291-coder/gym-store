// A dedicated document keeps storefront URLs, searches and form fields outside the Pixel document.
(() => {
  if (parent === window) return;
  let initialized = "";
  const seen = new Set();
  addEventListener("message", event => {
    if (event.origin !== location.origin || event.source !== parent) return;
    const {dataset, receipt} = event.data || {};
    if (!/^\d{5,24}$/.test(dataset) || !["Search","ViewContent","AddToCart","AddToWishlist","InitiateCheckout","Purchase","OrderPlaced","CODAdvancePaid"].includes(receipt?.eventName) ||
      typeof receipt.eventId !== "string" || !receipt.eventId || seen.has(receipt.eventId)) return;
    if (!initialized) {
      const fbq = function () {
        if (fbq.callMethod) fbq.callMethod.apply(fbq,arguments);
        else fbq.queue.push(arguments);
      };
      fbq.queue = []; fbq.loaded = true; fbq.version = "2.0"; fbq.push = fbq;
      window.fbq = window._fbq = fbq;
      fbq("set","autoConfig",false,dataset);
      fbq("init",dataset);
      const script = document.createElement("script"); script.async = true;
      script.referrerPolicy = "no-referrer"; script.src = "https://connect.facebook.net/en_US/fbevents.js";
      document.head.appendChild(script);
      initialized = dataset;
    }
    if (initialized !== dataset) return;
    seen.add(receipt.eventId);
    window.fbq(["OrderPlaced","CODAdvancePaid"].includes(receipt.eventName) ? "trackSingleCustom" : "trackSingle",dataset,receipt.eventName,receipt.data,{eventID:receipt.eventId});
  });
})();
