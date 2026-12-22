import assert from "node:assert/strict";
import path from "node:path";
import { toIST } from "../src/utils/brandPromotions.js";

// Controlled admin session inside the storefront runner. The context blocks
// all external requests. Campaign and stock changes exist only in this closure.
export async function checkPromotionEditor({ check, context, visit, products, output }) {
  await check("Brand promotions editing, scheduling, stock refusal and lifecycle", async () => {
    const { c, p } = await context(1440, { signedIn: true });
    const brand = "Atlas";
    const product = { ...products[0], brand, name: "Track jacket" };
    const id = "ac0000000000000000000001";
    const changes = [];
    let layout, record, paused = false, stock = true;
    const button = name => p.locator(".bp-centre").getByRole("button", { name, exact: true });
    const waitStatus = state => p.locator(".bp-entry .bp-status.bp-" + state).waitFor();
    const now = Date.now();
    const later = toIST(now + 2 * 86400000);
    const earlier = toIST(now - 86400000);
    try {
      p.on("dialog", dialog => dialog.accept());
      await c.addInitScript(() => localStorage.setItem("gymdrobe.web-opening.seen.v1", "1"));
      await p.route(url => /^\/api\/(?:auth\/me|brands\/admin|promotions\/admin)(?:\/|$)/.test(url.pathname), route => {
        const req = route.request();
        const pathname = new URL(req.url()).pathname;
        const method = req.method();
        const send = payload => route.fulfill({ json: { success: true, ...payload } });
        if (method === "OPTIONS") return route.fallback();
        if (pathname === "/api/auth/me") return send({
          user: { id: "507f1f77bcf86cd799439011", role: "admin", name: "Test Admin", email: "test@example.test" },
        });
        if (pathname === "/api/brands/admin") return send({ brands: [{ name: brand, key: "atlas" }] });
        if (!req.headers().authorization) return route.fulfill({ status: 401, json: { success: false } });
        if (method === "GET") {
          if (pathname.endsWith("/products")) return send({ products: stock ? [product] : [] });
          return send({ paused, layout, layoutRevision: layout ? 1 : 0, campaigns: record ? [record] : [] });
        }
        const body = req.postDataJSON();
        if (pathname.endsWith("/layout")) {
          layout = body;
          return send({ layout, layoutRevision: 1 });
        }
        if (pathname.endsWith("/settings")) {
          paused = body.paused;
          return send({ paused });
        }
        if (method !== "POST" && body.version !== record?.version) {
          return route.fulfill({ status: 409, json: { success: false, message: "Version conflict" } });
        }
        changes.push(body.action || method);
        const version = (record?.version || 0) + 1;
        if (method === "POST" || method === "PUT") {
          record = { ...body, _id: id, version, state: "draft", status: "draft", metrics: { impressions: 10, clicks: 2 } };
        } else {
          if (!stock) return route.fulfill({ status: 409, json: { success: false, message: "No eligible stock" } });
          const status = body.action === "pause" ? "paused" :
            Date.parse(record.startsAt) > now ? "scheduled" : "active";
          record = { ...record, version, state: status === "paused" ? "paused" : "published", status };
        }
        return send({ campaign: record });
      });

      await visit(p, "/admin/marketing/brand-promotions?brand=Atlas");
      const editor = p.locator(".bp-editor");
      await editor.getByLabel("Campaign type").selectOption("sponsored-brand");
      assert.ok(await editor.getByLabel("Sponsored placement").isChecked());
      await editor.getByLabel("Start (IST)", { exact: true }).fill(later);
      await editor.locator(".bp-products input").first().check();
      await button("Fill blank copy").click();
      await editor.locator(".bp-banner").getByText("Sponsored").waitFor();
      await p.screenshot({ path: path.join(output, "admin-brand-campaign-preview.png"), fullPage: true });
      await button("Mobile").click();
      await editor.locator(".bp-banner.bp-phone").waitFor();
      await button("Save draft").click();
      await waitStatus("draft");
      assert.equal(record.sponsored, true);
      assert.deepEqual(record.productIds, [String(product._id || product.id)]);
      assert.equal(toIST(record.startsAt), later);
      await button("Schedule").click();
      await waitStatus("scheduled");
      await p.locator(".bp-centre summary").filter({ hasText: "Campaign calendar" }).click();
      await button("Next month").click();
      await button("Previous month").click();
      await button("Pause").click();
      await waitStatus("paused");
      await p.locator(".bp-entry").getByRole("button", { name: "Edit & preview" }).click();
      await editor.getByLabel("Start (IST)", { exact: true }).fill(earlier);
      await button("Save draft").click();
      await waitStatus("draft");
      stock = false;
      await button("Publish now").click();
      await p.locator(".bp-centre [role=alert]").filter({ hasText: "No eligible stock" }).waitFor();
      await waitStatus("draft");
      stock = true;
      await button("Publish now").click();
      await waitStatus("active");
      await button("Pause").click();
      await waitStatus("paused");
      await button("Resume").click();
      await waitStatus("active");
      await button("Pause placements").click();
      await button("Resume placements").waitFor();
      assert.ok(paused);
      await button("Resume placements").click();
      await button("Pause placements").waitFor();
      assert.equal(paused, false);
      await p.setViewportSize({ width: 390, height: 844 });
      await p.screenshot({ path: path.join(output, "admin-brand-campaign-mobile.png"), fullPage: true });
      assert.equal(await p.locator(".bp-entry a").getAttribute("href"), "/promotions/" + id);
      record.status = "expired";
      await button("Refresh").click();
      await waitStatus("expired");
      assert.equal(await p.locator(".bp-entry a").count(), 0);
      const builder = p.locator(".gd-layout");
      await builder.locator(":scope > summary").click();
      await builder.getByLabel("Campaign ribbon").fill("Run together");
      await builder.getByLabel("Colour theme").selectOption("mint");
      await builder.getByLabel("Rotate campaigns").check();
      assert.equal(await builder.locator(".gd-ribbon").innerText(),"Run together");
      await button("Move up Women’s workout gear").click();
      assert.equal(await builder.locator(".gd-layout-preview strong").first().textContent(), "Women’s workout gear");
      await button("Desktop layout").click();
      assert.equal(await builder.locator(".gd-layout-preview strong").first().textContent(), "Featured gear");
      await p.screenshot({ path: path.join(output, "admin-homepage-builder.png"), fullPage: true });
      await button("Publish homepage layouts").click();
      await p.getByText("Homepage layouts saved.", { exact: true }).waitFor();
      assert.equal(layout.mobile[0].id, "women");
      assert.equal(layout.desktop[0].id, "featured");
      assert.equal(layout.revision, 0);
      assert.deepEqual(layout.style, {ribbon:"Run together", palette:"mint", rotate:true});
      assert.deepEqual(changes, ["POST", "publish", "pause", "PUT", "publish", "publish", "pause", "resume"]);
    } finally {
      await c.close();
    }
  });
}
