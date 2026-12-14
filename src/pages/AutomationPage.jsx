import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { request } from "./AutomaticBrandImporter";
import "./AutomationPage.css";

function time(value) {
  return value ? new Date(value).toLocaleString("en-IN", {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }) + " IST" : "No check recorded";
}

function Manager({ role, title, metrics, stale }) {
  const status = stale ? "Check pending" : role.status;
  return <section className="op-manager">
    <header><h2>{title}</h2><span data-active={status === "Active"}>{status}</span></header>
    <dl>{metrics.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{(value ?? 0).toLocaleString("en-IN")}</dd></div>)}</dl>
    <footer>Last successful check<br /><strong>{time(role.lastCheck)}</strong>
      {!!role.delayed && <p>{role.delayed} brand checks delayed</p>}
    </footer>
  </section>;
}

export default function AutomationPage() {
  const { token } = useAuth();
  const [data, update] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!token) return;
    let timer, pending;
    async function refresh() {
      clearTimeout(timer);
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      if (document.hidden) return;
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const result = await request(token, "/automation", "GET", null, controller.signal);
        if (pending === controller) {
          update(result);
          setError(false);
        }
      } catch {
        if (pending === controller) setError(true);
      } finally {
        clearTimeout(timeout);
        if (pending === controller) timer = setTimeout(refresh, 30000);
      }
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      clearTimeout(timer);
      const prev = pending;
      pending = null;
      prev?.abort();
    };
  }, [token]);
  const { inventory, pricing, counts: c, orders } = data || {};
  return <div className="op-page">
    <h1>Store automation</h1>
    <Link to="/admin/operations">Operations, purchasing and finance →</Link>
    {error ? <p role="alert">Unable to refresh. Showing the last results while we retry.</p>
      : <p aria-live="polite">{data ? "Updated " + time(data.asOf) : "Checking your store…"}</p>}
    {data && <>
      <section className="op-orders">
        <div><h2>{orders.pending} items awaiting your purchase</h2>
          <p>{orders.urgent ? orders.urgent + " urgent items need review" : "No urgent order alerts"}</p>
          {(!orders.lastCheck || Date.parse(data.asOf)-Date.parse(orders.lastCheck)>180000) &&
            <p>Order monitoring check pending</p>}
        </div>
        <Link to="/admin/manual-fulfilment">Manage customer orders →</Link>
      </section>
      <div className="op-team">
        <Manager title="Brand research & inventory manager" role={inventory} stale={error} metrics={[
          ["Brands monitored", inventory.brands], ["Imported products", c.products],
          ["Product options", c.variants], ["All options in stock", c.available],
          ["Some options in stock", c.partial], ["Sold out", c.sold],
          ["Stock unknown", c.unknown], ["Restocked today", c.restocked],
          ["Unusual stock changes", c.stockSignals],
        ]} />
        <Manager title="Pricing & listing manager" role={pricing} stale={error} metrics={[
          ["Brands monitored", pricing.brands], ["Prices calculated", c.priced],
          ["Final prices", c.finalPrices], ["Display only", c.displayOnly],
          ["Page price matches (variants)", c.pageMatches], ["Conflicting prices (products)", c.priceConflicts],
          ["Published to store", c.visible], ["Available to buy", c.purchasable],
          ["Current offers", c.offers], ["Awaiting checks", c.awaiting],
          ["Missing verified MRP", c.missingMRP], ["Pricing issues", c.pricingIssues],
        ]} />
      </div>
      {(c.missingMRP > 0) && <p className="op-help">Stock and price checks are separate. {c.missingMRP} products still need a verified maximum retail price.
        {" "}<Link to="/admin/automatic-brand-importer">Connect one brand price list →</Link></p>}
    </>}
    <details><summary>Advanced settings</summary>
      <nav>
        <Link to="/admin/automatic-brand-importer">Brand importer</Link>
        <Link to="/admin/brands/inventory">Inventory and sync history</Link>
        <Link to="/admin/brands/pricing">Pricing and offers</Link>
      </nav>
    </details>
  </div>;
}
