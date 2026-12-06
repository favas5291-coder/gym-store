import {startStorefrontFixture} from "./storefront-fixture.mjs";

const account = "507f1f77bcf86cd799439011";
const photoId = "507f1f77bcf86cd799439012";

export async function startSupplierFixture(port, extraMiddleware, clientScript) {
  process.env.VITE_MARKETPLACE_ENABLED = "true";
  process.env.VITE_API_URL = "http://127.0.0.1:" + port + "/api";
  let uploadCount = 0;
  // Keep the fixture available to Chrome even while Android has disconnected the
  // debugger or recreated the tab. Requests during restoration use the same API.
  const fixture = await startStorefrontFixture(port, (req, res, next) => {
    if (extraMiddleware?.(req, res)) return;
    const path = req.url.split("?")[0];
    if (!path.startsWith("/api/") || path === "/api/products") return next();
    let data = {};
    if (path === "/api/auth/me") data = {user: {id: account, role: "supplier", name: "Fixture supplier"}};
    if (path === "/api/auth/draft-key") data = {key: Buffer.alloc(32, 3).toString("base64")};
    if (path === "/api/marketplace/me") data = {account: {id: account, status: "active", business: {
      displayName: "Fixture supplier", brands: ["Fixture"], categories: ["Clothing"],
    }}};
    if (path === "/api/marketplace/media" && req.method === "POST") {
      req.resume();
      uploadCount++;
      data = {media: {id: photoId, url: "/api/marketplace/media/" + photoId, preview: "/brand/gymdrobe-wordmark-green.png"}};
    }
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({success: true, ...data}));
  }, clientScript);
  return {...fixture, uploadCount: () => uploadCount};
}
