import {
  useEffect,
  useState,
} from "react";

import {
  useLocation,
} from "react-router-dom";

import {
  analyticsConfigured,
  getAnalyticsConsent,
  initAnalytics,
  setAnalyticsConsent,
  trackPageView,
} from "../utils/analytics.js";

const speedKey = "gymdrobe-speed-consent-v1";
const api = (import.meta.env.VITE_API_URL || "").trim().replace(/\/+$/, "");
const endpoint = /^https:\/\/[^/?#]+\/api$/.test(api) ? api + "/performance/vitals" : "";
const privateMode = typeof navigator === "undefined" || navigator.globalPrivacyControl || navigator.doNotTrack === "1";
let disabledHere = false;

function speedAllowed() {
  try {
    return !privateMode && !disabledHere && localStorage.getItem(speedKey) === "yes";
  } catch {
    return false;
  }
}

// Start only with permission saved before this visit. If the customer
// opts in now, we never transmit timing entries from before that choice.
const landing = typeof window === "undefined" ? "" : window.location.pathname;
const firstGroup = landing === "/shop" && new URLSearchParams(window.location.search).has("search");
const activeVisit = Boolean(endpoint && landing && speedAllowed() &&
  document.visibilityState === "visible" && Math.random() < 0.1);
let sampledPath = landing, sampledSearch = firstGroup;
if (activeVisit) {
  import("../utils/storefrontVitals.js").then(({ observeStorefront }) => {
    if (!activeVisit || window.location.pathname !== landing || sampledPath !== landing) return;
    observeStorefront({ browser: window, endpoint, allowed: speedAllowed, send: fetch });
  }).catch(() => {});
}

export default function AnalyticsController() {
  const { pathname, search } = useLocation();
  const [speed, setSpeed] = useState(speedAllowed);
  const [problem, setProblem] = useState(false);
  const searchPage = pathname === "/shop" && new URLSearchParams(search).has("search");
  useEffect(() => {
    if (activeVisit && (pathname !== sampledPath || searchPage !== sampledSearch)) {
      sampledPath = pathname;
      sampledSearch = searchPage;
      window.dispatchEvent(new Event("gymdrobe-document-end"));
    }
  }, [pathname, searchPage]);
  useEffect(() => {
    const sync = () => setSpeed(speedAllowed());
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  function setSharing(value) {
    disabledHere = !value;
    try {
      localStorage.setItem(speedKey, value ? "yes" : "no");
      setProblem(false);
    } catch {
      disabledHere = true;
      setProblem(true);
    }
    setSpeed(speedAllowed());
    window.dispatchEvent(new Event("gymdrobe-speed-change"));
  }
  return <>
    <AnalyticsPreferences />
    {endpoint && !privateMode && /^\/(?:shop|account|help)?\/?$/.test(pathname) && (
      <details style={{ padding: "14px 20px", maxWidth: 720, margin: "0 auto" }}>
        <summary style={{ cursor: "pointer" }}>Page speed preferences</summary>
        <p>Help GymDrobe spot slow pages. We sample 1 in 10 visits after you opt in.
          Reports include page, navigation, image and scrolling times, page type and screen size group. We leave out
          product names, search terms, order details and account identifiers.</p>
        <label style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 44 }}>
          <input type="checkbox" checked={speed} onChange={e => setSharing(e.target.checked)} />
          Share page speed measurements from this device
        </label>
        {problem && <p role="status">Sharing is off for this visit. Your browser couldn’t save the choice.</p>}
      </details>
    )}
  </>;
}

function AnalyticsPreferences() {
  const { pathname } = useLocation();

  const [preference, setPreference] =
    useState(getAnalyticsConsent);

  const [editing, setEditing] =
    useState(false);

  useEffect(() => {
    function update() {
      initAnalytics();
      trackPageView(pathname);

      setPreference(
        getAnalyticsConsent(),
      );
    }

    update();

    window.addEventListener(
      "gymdrobe-analytics-ready",
      update,
    );

    return () => {
      window.removeEventListener(
        "gymdrobe-analytics-ready",
        update,
      );
    };
  }, [pathname]);

  if (!analyticsConfigured) {
    return null;
  }

  function choose(value) {
    setAnalyticsConsent(value);
    setPreference(value);
    setEditing(false);
  }

  if (preference && !editing) {
    return (
      <div
        style={{
          padding: "12px 20px",
          textAlign: "center",
        }}
      >
        <button
          type="button"
          className="text-link"
          onClick={() => setEditing(true)}
        >
          Analytics preferences
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="Analytics preferences"
      style={{
        padding: "20px",
        borderTop: "1px solid #ddd",
        background: "#fff",
        color: "#171717",
      }}
    >
      <div
        style={{
          maxWidth: "1120px",
          margin: "0 auto",
        }}
      >
        <strong>
          Help improve GymDrobe
        </strong>

       <p>
  Allow GymDrobe to count promotion views and clicks, and allow
  optional Google Analytics to measure page visits and shopping activity. Google Analytics processes
  browser, device and network information. Our shopping
  events do not include your name, email, delivery
  address or payment credentials. You can change your
  choice through Analytics preferences.
</p>

        <div className="purchase-actions">
          <button
            className="button"
            type="button"
            onClick={() => choose("granted")}
          >
            Allow analytics
          </button>

          <button
            className="button secondary"
            type="button"
            onClick={() => choose("denied")}
          >
            No thanks
          </button>
        </div>
      </div>
    </section>
  );
}
