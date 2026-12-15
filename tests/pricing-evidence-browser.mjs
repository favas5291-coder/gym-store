import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";

// Synthetic saved data only. No supplier, checkout or payment requests.
const port = 49742;
const origin = "http://127.0.0.1:" + port;
process.env.VITE_API_URL = origin + "/api";
const server = await createServer({
  logLevel: "error",
  server: { host: "127.0.0.1", port, strictPort: true },
});
const source = { id: "test-brand", name: "Fixture", priceMode: "smart99", syncPrice: true };
const variant = {
  color: "Blue", size: "XS", sku: "BLUE-XS", variantId: "25", productId: "12",
  verificationStatus: "verified", evidenceType: "Official variant page",
  verifiedMRPPaise: 79900, evidenceURL: "https://partner.example/products/leggings?variant=25",
  verifiedAt: "2026-12-15T10:00:00.000Z",
};
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.GYMDROBE_CHROMIUM_PATH });
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ serviceWorkers: "block", viewport: { width, height: 900 } });
    const errors = [];
    let reads = 0;
    page.on("pageerror", e => errors.push(e.message));
    page.setDefaultTimeout(12000);
    await page.addInitScript(() => localStorage.setItem("gymdrobe-auth-token", "test-admin"));
    await page.route("**/*", route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith("/api/")) return route.continue();
      const send = obj => route.fulfill({ json: { success: true, ...obj } });
      const path = url.pathname.replace("/api/admin/partner-imports", "");
      if (path === "/api/auth/me") return send({ user: { id: "demo", role: "admin", name: "Test Admin" } });
      if (path === "") return send({ sources: [source] });
      if (path === "/pricing/preview")
        return send({ rules: [], totals: {}, rows: [{ id: "demo", name: "Test leggings", issues: [], options: [variant] }] });
      if (path === "/pricing/evidence/demo") {
        assert.equal(req.method(), "GET");
        assert.equal(req.headers().authorization, "Bearer test-admin");
        reads++;
        return send({ options: [variant, { sku: "BLUE-M", verificationStatus: "missing" }] });
      }
      if (path.startsWith("/pricing/")) errors.push(path);
      return send({ products: [] });
    });
    await page.goto(origin + "/admin/brands/pricing?source=test-brand");
    await page.getByRole("button", { name: "Preview price changes" }).click();
    await page.getByText(/Test leggings/).click();
    assert.equal(reads, 0);
    const view = page.getByRole("button", { name: "View MRP evidence" });
    await view.click();
    const report = page.getByRole("region", { name: "MRP evidence by variant" });
    await report.getByText(/₹799 · verified/).waitFor();
    await report.getByText(/MRP — · missing/).waitFor();
    assert.equal(await report.locator("a").getAttribute("href"), variant.evidenceURL);
    assert.equal(reads, 1);
    await page.getByRole("button", { name: "Hide MRP evidence" }).click();
    await view.click();
    await report.getByText(/₹799 · verified/).waitFor();
    assert.equal(reads, 2);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log("Saved MRP evidence loads on demand on mobile and desktop.");
} finally {
  await browser?.close();
  await server.close();
}
