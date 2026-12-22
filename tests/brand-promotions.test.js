import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newCampaign, toIST, editCampaign, campaignBody, sharedSlots, createCopy, changeBrand, previewMedia, rate, campaignMonth, monthStart,
} from "../src/utils/brandPromotions.js";

const now = Date.parse("2026-12-31T19:30:00Z");
const item = {
  ...newCampaign("GymDrobe", now), name: "New year", _id: "1", version: 2, state: "published",
  startsAt: "2026-12-31T19:30:00Z", endsAt: "2027-01-01T19:30:00Z",
  metrics: { impressions: 10, clicks: 1 }, sponsored: true, productIds: ["one"],
};

test("campaign picker round trips India time independently of local time zone", () => {
  assert.equal(toIST(now), "2027-01-01T01:00");
  const form = editCampaign(item);
  const body = campaignBody(form);
  assert.equal(body.startsAt, "2026-12-31T19:30:00.000Z");
  assert.equal(body.version, 2);
  assert.equal(body.state, undefined);
  assert.equal(body.metrics, undefined);
  assert.throws(() => campaignBody({ ...form, endsAt: form.startsAt }), /end/);
  assert.throws(() => campaignBody({ ...form, endsAt: "2027-02-30T12:00" }), /date/);
});

test("duplicates keep disclosure, drop identifiers and use a new week", () => {
  const form = editCampaign(item, true, now);
  assert.equal(form.sponsored, true);
  assert.equal(form._id, undefined);
  assert.equal(form.version, undefined);
  assert.equal(form.endsAt, "2027-01-08T01:00");
  assert.equal(sharedSlots(form, [item]).length, 1);
  assert.equal(sharedSlots({ ...form, startsAt: toIST(item.endsAt) }, [item]).length, 0);
  assert.equal(sharedSlots({ ...form, placements: ["brand"] }, [item]).length, 0);
  assert.equal(sharedSlots(editCampaign(item), [item]).length, 0);
});

test("switching brand clears creative and product choices, copy preserves edits", () => {
  const form = changeBrand(editCampaign(item), "New brand");
  assert.equal(form.productIds.length, 0);
  assert.equal(form.logo, "");
  const copy = createCopy({ ...form, headline: "My headline" });
  assert.equal(copy.headline, "My headline");
  assert.equal(copy.description.includes("New brand"), true);
  assert.equal(copy.description.includes("%"), false);
});

test("previews reject untrusted URL schemes and empty CTR stays unknown", () => {
  assert.equal(previewMedia("//example.com/ad"), "");
  assert.equal(previewMedia("/\\example.com/ad"), "");
  assert.equal(previewMedia("javascript:alert(1)"), "");
  assert.equal(previewMedia("/asset.webp"), "/asset.webp");
  assert.equal(rate(item.metrics), "10.0%");
  assert.equal(rate({ impressions: 0, clicks: 0 }), "—");
});

test("promotion calendar honours IST midnight, pause and exclusive campaign ends", () => {
  const ending = { ...item, endsAt: "2027-01-01T18:30:00Z" };
  const paused = { ...item, state: "paused", startsAt: ending.endsAt };
  const { days, offset } = campaignMonth("2027-01-15", [ending, paused, { ...item, state: "draft" }]);
  assert.equal(offset, 4);
  assert.equal(days[0].campaigns.length, 1);
  assert.equal(days[0].campaigns[0], ending);
  assert.equal(days[1].campaigns.length, 1);
  assert.equal(days[1].campaigns[0], paused);
  assert.equal(days[2].campaigns.length, 0);
  assert.equal(monthStart("2027-01-01", -1), "2026-12-01");
  assert.equal(monthStart("2026-12-31", 1), "2027-01-01");
  assert.equal(campaignMonth("2028-02-15", []).days.length, 29);
});
