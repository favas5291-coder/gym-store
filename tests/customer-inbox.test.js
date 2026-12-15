import test from "node:test";
import assert from "node:assert/strict";
import { safeDestination, inbox, cartIds } from "../src/services/inbox.js";
import { copy, locale } from "../src/services/inboxCopy.js";
import { browserReady } from "../src/services/browserAlerts.js";

test("Inbox navigation accepts only internal shopping destinations", () => {
  const id = "a".repeat(24);
  for (const url of ["/orders/" + id, "/orders/" + id + "/track", "/cart", "/product/" + id + "?size=M&colour=Grey"]) {
    assert.equal(safeDestination(url), url);
  }
  for (const url of ["/checkout", "https://example.test", "//example.test", "/orders/../admin", "javascript:alert(1)", "/product/bad", undefined]) {
    assert.equal(safeDestination(url), "/notifications");
  }
  assert.deepEqual(cartIds([{ id }, { _id: id }, { id: "demo" }]), [id]);
});

test("Inbox requests isolate owner credentials and never cache messages", async () => {
  const guest = "gco_" + "a".repeat(64);
  for (const actor of [guest, "fixture-account"]) {
    await inbox(actor, "/preferences", "PATCH", { orders: false }, async (url, req) => {
      assert.ok(url.endsWith("/messages/preferences"));
      assert.equal(req.cache, "no-store");
      assert.equal(req.method, "PATCH");
      assert.equal(req.headers.Authorization, actor === guest ? undefined : "Bearer fixture-account");
      assert.equal(req.headers["X-GymDrobe-Guest"], actor === guest ? guest : undefined);
      assert.deepEqual(JSON.parse(req.body), { orders: false });
      return { ok: true, json: async () => ({ success: true }) };
    });
  }
  await assert.rejects(inbox("", "", "GET", null, () => { throw new Error("Unexpected fetch"); }), /Missing session/);
  await assert.rejects(inbox(guest, "", "GET", null, () => ({ ok: false, json: async () => ({}) })), /Inbox request failed/);
});

test("Customer choices are translated and unavailable push cannot prompt", () => {
  for (const language of ["en", "hi", "ml"]) {
    assert.deepEqual(Object.keys(copy(language)).sort(), Object.keys(copy("en")).sort());
    assert.equal(locale(language + "-IN"), language);
  }
  assert.equal(locale("unknown"), "en");
  assert.equal(browserReady({ push: false }), false);
});
