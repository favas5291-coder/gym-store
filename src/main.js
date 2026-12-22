import { createElement, StrictMode } from "react";
import { createRoot } from "react-dom/client";

import AuthProvider from "./context/AuthContext.jsx";
import App from "./App.jsx";
import PwaProvider from "./context/PwaContext.jsx";

import "./style.css";
import "./features.css";
import "./mobile-commerce.css";
import "./utils/accessibility.css";
import "./styles/storefront-premium.css";
import "./styles/flagship-mobile-cinema.css";
import "./styles/premium-controls.css";
import "./styles/search-mobile-premium.css";
import "./styles/product-gallery-mobile.css";

import { readStorage } from "./utils/storage.js";
import { importGuestShopping } from "./utils/shopperStorage.js";

const root = document.getElementById("app");

if (!root) {
  throw new Error('Missing root element with id "app".');
}

const application = createRoot(root);

function openStore() {
  importGuestShopping(readStorage("gymdrobe-user", null));
  application.render(
    createElement(
      StrictMode,
      null,
      createElement(
        AuthProvider,
        null,
        createElement(PwaProvider, null, createElement(App)),
      ),
    ),
  );
}

// During an emergency build do not mount the store, session or cart providers
// until a fresh, credential-free catalogue check confirms API recovery.
if (window.__GYMDROBE_NAVIGATION_ONLY__ === true) {
  const entrance = root.querySelector("[data-saved-entrance]");
  if (!entrance) root.textContent = "Opening the GymDrobe catalogue…";
  // Fetch only the same-origin public index while the browser downloads
  // the browse module. Leave the initial campaign visible until both arrive.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const directory = fetch("/browse-directory.json", {
    signal: controller.signal, credentials: "omit", cache: "no-store",
    redirect: "error", referrerPolicy: "no-referrer", headers: { Accept: "application/json" },
  }).then(response => response.ok ? response.json() : null)
    .catch(() => null).finally(() => clearTimeout(timer));
  Promise.all([import("./components/OutageGate.jsx"), directory]).then(([{ default: OutageGate }, saved]) => {
    application.render(createElement(OutageGate, { onRecovered: openStore, saved }));
  }).catch(() => {
    const retry = document.createElement("a");
    retry.href = "/shop";
    retry.textContent = "The catalogue could not load. Retry";
    if (entrance) entrance.append(retry);
    else root.replaceChildren(retry);
  });
} else {
  openStore();
}

import "./native/shopping-navigation.css";
import "./styles/approved-theme.css";
import "./styles/home-editorial.css";

import "./components/MarketShell.css";
import "./styles/market-home.css";
