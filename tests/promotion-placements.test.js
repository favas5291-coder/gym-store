import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { activeCampaigns, brandStorePath, placementParams, promotionMeasurementAllowed, promotionMedia, publicCampaignId } from "../src/utils/promotions.js";
import { publicProductRoute } from "../src/utils/publicProductRoute.js";
import { orderableOffer } from "../src/utils/productPurchase.js";

const now = Date.parse("2026-11-19T10:00:00+05:30");
const product = { id: "b".repeat(24), name: "Fixture training socks", price: 249, stock: 1 };
const campaign = {
  _id: "a".repeat(24), brand: "Example", headline: "Training day",
  startsAt: new Date(now).toISOString(), endsAt: new Date(now + 60000).toISOString(),
  products: [product],
};

test("a campaign starts inclusively, expires exclusively and fails closed for invalid dates", () => {
  const live = (fields = {}, at = now) => activeCampaigns([{ ...campaign, ...fields }], at, orderableOffer).length;
  assert.equal(live(), 1);
  assert.equal(live({}, now - 1), 0);
  assert.equal(live({}, now + 60000), 0);
  assert.equal(live({ endsAt: "unknown" }), 0);
  assert.equal(live({ startsAt: "unknown" }), 0);
  assert.equal(live({ products: [{ ...product, brand: "Different brand" }] }), 0);
  assert.equal(live({ _id: "../../checkout" }), 0);
  assert.equal(live({ endsAt: null }), 1);
});

test("remove duplicate promotions and products on hold, and never advertise empty collections", () => {
  const hold = { ...product, id: "f".repeat(24), purchaseEligible: false };
  const unavailable = { ...product, stock: 0 };
  const list = activeCampaigns([
    null, { ...campaign, products: [] }, { ...campaign, products: [hold, unavailable] },
    { ...campaign, products: [hold, product] }, campaign
  ], now, orderableOffer);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].products, [product]);
  assert.equal(activeCampaigns([{ ...campaign, products: [{ ...product, catalogueOnly: true }] }], now, orderableOffer).length, 0);
});

test("public cards reject unsafe media URLs and invalid ids", () => {
  for (const value of ["data:text/html,bad", "javascript:open()", "//bad.invalid", "https://user@bad.invalid/", "http://bad.invalid", "/\\evil"]) {
    assert.equal(promotionMedia(value), "");
  }
  assert.equal(promotionMedia("/photos/item.webp"), "/photos/item.webp");
  assert.equal(promotionMedia("https://example.org/art.webp"), "https://example.org/art.webp");
  assert.equal(publicCampaignId(campaign._id), true);
  assert.equal(publicCampaignId("../admin"), false);
});

test("promote relevant search, brand and category results and exclude sensitive searches", () => {
  assert.deepEqual(placementParams("?search=gym+bags&brand=Example"),
    { placement: "search", q: "gym bags", brand: "Example", category: "" });
  assert.equal(placementParams("", "BAG").placement, "category");
  assert.equal(placementParams("?brand=Example").placement, "brand");
  for (const value of ["", "?search=test%40example.org", "?search=1234567890", "?brand=A,B", "?search=1234+5678", "?brand=A&brand=B", "?brand=A&page=2"]) {
    assert.equal(placementParams(value), null);
  }
});

test("campaign measurement requires opt-in and honours browser privacy choices", () => {
  assert.equal(promotionMeasurementAllowed("granted", {}), true);
  for (const choice of [null, "denied", undefined]) assert.equal(promotionMeasurementAllowed(choice, {}), false);
  assert.equal(promotionMeasurementAllowed("granted", { globalPrivacyControl: true }), false);
  assert.equal(promotionMeasurementAllowed("granted", { doNotTrack: "1" }), false);
});

test("deep links go to the public shell, with paging scoped to the exact brand", async () => {
  const path = brandStorePath("  ACME  & Co ");
  assert.equal(path, "/brands/store/acme%20%26%20co");
  assert.equal(brandStorePath(".."), "/brands");
  assert.equal(brandStorePath("x/y"), "/brands");
  assert.equal(publicProductRoute(path, "?page=2", {}), "/products?view=cards&limit=12&brand=acme+%26+co&page=2");
  assert.equal(publicProductRoute(path, "?search=shoes", {}), "/products");
  const { routes } = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
  const resolve = pathname => routes.find(rule => rule.src && !rule.has && !rule.continue && new RegExp(rule.src).test(pathname));
  assert.equal(resolve(path).dest, "/storefront-shell.html");
  assert.equal(resolve("/promotions/" + campaign._id).dest, "/storefront-shell.html");
  assert.equal(resolve("/brands/unknown").status, 404);
  assert.equal(resolve("/promotions/not-an-id").status, 404);
});
