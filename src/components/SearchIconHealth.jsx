import { useState } from "react";

const reports = "https://github.com/favas5291-coder/gym-store/actions/workflows/search-icon-health.yml";
const icon = "/favicon-96x96.png";

async function inspect() {
  const checks = [
    ["Homepage and canonical", "/", async response => {
      const head = new DOMParser().parseFromString(await response.text(), "text/html").head;
      const links = head.querySelectorAll('link[rel="canonical"]');
      const tiles = head.querySelectorAll('link[rel~="icon"][sizes="96x96"]');
      return links.length === 1 && links[0].href === "https://www.gymdrobe.com/" &&
        tiles.length === 1 && tiles[0].getAttribute("href") === icon && tiles[0].type === "image/png" &&
        !/noindex|none/i.test(head.querySelector('meta[name="robots"]')?.content || "");
    }],
    ["HTTPS and security headers", "/", async response =>
      response.url.startsWith("https://") && /max-age=[1-9]/i.test(response.headers.get("strict-transport-security") || "") &&
      response.headers.get("x-content-type-options") === "nosniff"],
    ["Approved 96 × 96 PNG", icon, async response => {
      if (!response.headers.get("content-type")?.startsWith("image/png")) return false;
      const hash = await crypto.subtle.digest("SHA-256", await response.arrayBuffer());
      return Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,"0")).join("") ===
        "8a1c7ac8a0adec9ed822eec19a2318297c3da5f5237d4c3bd47169b71238b462";
    }],
    ["Public crawler rules", "/robots.txt", async response =>
      (await response.text()).replace(/\r/g,"").trim() ===
      "User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: https://www.gymdrobe.com/sitemap.xml"]
  ];
  return Promise.all(checks.map(async ([label, path, verify]) => {
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(), 12000);
    try {
      const response = await fetch(path, {cache:"no-store",credentials:"omit",signal:controller.signal});
      if (!response.ok) return [label, "HTTP "+response.status];
      const valid = !response.redirected && !/noindex|noimageindex|none/i.test(response.headers.get("x-robots-tag")||"") && await verify(response);
      return [label, valid ? "Passed" : "Review "+path];
    } catch {
      return [label, "Could not check "+path];
    } finally { clearTimeout(timeout); }
  }));
}

export default function SearchIconHealth() {
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try { setResult({rows:await inspect(),time:new Date().toLocaleString("en-IN")}); }
    finally { setBusy(false); }
  }
  return <details className="gd-seo">
    <summary>Website health · HTTPS and Google Search</summary>
    <p>Check the public files served by this website. Google chooses when to refresh the icon.</p>
    <button type="button" className="button secondary" onClick={run} disabled={busy}>
      {busy ? "Checking…" : "Check website health"}
    </button>
    <div role="status">
      {result && <><p>Checked {result.time}</p>
        {result.rows.map(([name,status])=><div className="gd-seo-row" key={name}>{name}<strong>{status}</strong></div>)}</>}
    </div>
    <p>Google crawl, indexing, last request and Search icon display remain unverified. See the scheduled reports for technical errors and automatic retries.</p>
    <p>Browser warning? Pause checkout on that device and open the warning for details. Review the certificate report, Safe Browsing and Security Issues in Search Console. These checks cannot confirm Google’s security status.</p>
    <nav aria-label="Website diagnostics">
      <a href="https://github.com/favas5291-coder/gym-store/actions/workflows/storefront-trust.yml" target="_blank" rel="noreferrer">Certificate and DNS reports</a>
      <a href="https://transparencyreport.google.com/safe-browsing/search?url=www.gymdrobe.com" target="_blank" rel="noreferrer">Check Safe Browsing</a>
      <a href={icon} target="_blank" rel="noreferrer">View website icon</a>
      <a href={reports} target="_blank" rel="noreferrer">Reports and issues</a>
      <a href="https://search.google.com/search-console" target="_blank" rel="noreferrer">Open Search Console</a>
    </nav>
  </details>;
}
