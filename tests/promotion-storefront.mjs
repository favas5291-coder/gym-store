import assert from "node:assert/strict";
import path from "node:path";

// Runs inside the local Vite fixture. Page routes take priority over the
// shared context mock. No live campaign, checkout or analytics is touched.
export async function checkPromotions({ check, context, visit, products, output }) {
  const id = "ac0000000000000000000001";
  const brand = "Atlas";
  const item = {
    ...products[0], brand, stock: 1, stockStatus: "in-stock",
    colors: ["Black"], sizes: ["S", "M"], variants: { Black: { S: 0, M: 1 } },
  };
  const unavailable = { ...item, id: products[1].id, _id: products[1]._id,
    stock: 0, stockStatus: "out-of-stock", variants: { Black: { S: 0, M: 0 } } };
  const creative = {
    _id: id, brand, headline: "The training edit", sponsored: true, cta: "Shop collection",
    image: item.images[0], mobileImage: item.images[1], products: [unavailable, item],
    endsAt: new Date(Date.now() + 3600000).toISOString(),
  };

  for (const width of [390, 1440]) {
    await check(width + "px sponsored collection, exact option, brand store and pause", async () => {
      const { c, p } = await context(width, { catalogProducts: [item, unavailable] });
      const consent = width > 640;
      const events = [];
      let paused = false;
      try {
        await c.addInitScript(allow => {
          localStorage.setItem("gymdrobe.web-opening.seen.v1", "1");
          localStorage.setItem("gymdrobe-analytics-consent-v1", allow ? "granted" : "denied");
        }, consent);
        await p.route(url => url.pathname === "/api/brands", route => route.fulfill({
          json: { success: true, brands: [{ name: brand, key: "atlas" }] },
        }));
        await p.route(url => /^\/api\/promotions(?:\/|$)/.test(url.pathname), route => {
          const req = route.request();
          const url = new URL(req.url());
          if (req.method() === "POST" && url.pathname === "/api/promotions/" + id + "/events") {
            events.push(req.postDataJSON());
            return route.fulfill({ status: 204 });
          }
          if (url.pathname === "/api/promotions/" + id) {
            return route.fulfill(paused
              ? { status: 404, json: { success: false } }
              : { json: { success: true, campaign: creative } });
          }
          const placement = url.searchParams.get("placement");
          const matched = placement === "home" ||
            (placement === "brand" && url.searchParams.get("brand") === brand);
          return route.fulfill({ json: { success: true, campaigns: !paused && matched ? [
            { ...creative, _id: "b".repeat(24), endsAt: new Date(0).toISOString() },
            { ...creative, _id: "c".repeat(24), products: [unavailable] },
            { ...creative, _id: "d".repeat(24), products: [{ ...item, catalogueOnly: true }] },
            creative, creative,
          ] : [] } });
        });

        await visit(p, "/");
        const tile = p.locator('.gd-promo[data-placement="home"] .gd-promo-card');
        await tile.waitFor();
        assert.equal(await tile.count(), 1);
        assert.equal(await tile.locator(".gd-promo-brand span").textContent(), "Sponsored");
        assert.equal(await tile.getAttribute("href"), "/promotions/" + id);
        await tile.evaluate(el => el.scrollIntoView({ block: "center" }));
        const image = tile.locator("picture img");
        await image.evaluate(el => el.decode());
        assert.equal(await image.evaluate(el => el.currentSrc),
          new URL(width <= 640 ? creative.mobileImage : creative.image, p.url()).href);
        assert.ok(await tile.evaluate(el => {
          const rect = el.getBoundingClientRect();
          return rect.left >= -1 && rect.right <= innerWidth + 1 && rect.height > 0;
        }));
        await tile.screenshot({ path: path.join(output, "promotion-" + width + ".png") });
        await tile.click();
        await p.waitForURL(url => url.pathname === "/promotions/" + id);
        const option = p.locator(".gd-promo-shell .gd-promo-item");
        await option.waitFor();
        assert.equal(await option.count(), 1);
        const link = new URL(await option.getAttribute("href"), p.url());
        assert.equal(link.pathname, "/product/" + item.id);
        assert.equal(link.searchParams.get("colour"), "Black");
        assert.equal(link.searchParams.get("size"), "M");
        await p.locator("article.gd-promo-shell").screenshot({
          path: path.join(output, "promotion-collection-" + width + ".png"),
        });
        if (consent) {
          assert.deepEqual(events.map(event => event.type).sort(), ["click", "impression"]);
          for (const event of events) {
            assert.deepEqual(Object.keys(event).sort(), ["eventId", "placement", "type"]);
            assert.equal(event.placement, "home");
          }
        } else assert.deepEqual(events, []);

        await option.click();
        await p.waitForURL(url => url.pathname === link.pathname &&
          url.searchParams.get("colour") === "Black" && url.searchParams.get("size") === "M");
        const add = p.locator(".product-primary-actions").getByRole("button", { name: "Add to Bag", exact: true });
        await add.first().click();
        await p.getByText("✓ Added to your bag").waitFor();
        await visit(p, "/promotions/" + id);
        await p.locator("a.gd-promo-store-link").click();
        await p.waitForURL(url => url.pathname === "/brands/store/atlas");
        assert.equal(await p.locator(".gd-brand-store h1").textContent(), brand);
        const follow = p.locator(".gd-store-controls [aria-pressed]");
        await follow.click();
        await p.locator('.gd-store-controls [aria-pressed="true"]').waitFor();
        const brandTile = p.locator('.gd-promo[data-placement="brand"]');
        await brandTile.waitFor();
        paused = true;
        await p.evaluate(() => window.dispatchEvent(new Event("online")));
        await brandTile.waitFor({ state: "detached" });
        assert.ok(await p.locator(".gd-brand-store h1").isVisible());

        await visit(p, "/promotions/" + id);
        await p.locator('.gd-promo-shell a[href="/shop"]').waitFor();
        assert.equal(await option.count(), 0);
        if (!consent) assert.deepEqual(events, []);
      } finally {
        await c.close();
      }
    });
  }
}
