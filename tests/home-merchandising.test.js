import test from "node:test";
import assert from "node:assert/strict";
import { shelfOrder, defaultShelves } from "../src/utils/homeCollections.js";
import { keys, layoutBody, move, readLayout } from "../src/utils/homeMerchandising.js";

test("homepage layouts preserve independent device sorting and convert IST to UTC", () => {
  const form = readLayout();
  form.mobile = move(form.mobile, 1, 0);
  form.mobile[0].startsAt = "2031-04-01T08:30";
  const body = layoutBody(form, 7);
  assert.equal(body.revision, 7);
  assert.equal(body.mobile[0].id, "women");
  assert.equal(body.desktop[0].id, "featured");
  assert.equal(body.mobile[0].startsAt, "2031-04-01T03:00:00.000Z");
  assert.deepEqual(readLayout(body), form);
  form.mobile[0].endsAt = "2031-04-01T08:20";
  assert.throws(() => layoutBody(form, 7));
});

test("missing, corrupt or unavailable layout data keeps shopping accessible", () => {
  assert.deepEqual(keys, defaultShelves);
  for (const mobile of [null, [], ["featured", "unknown"], ["featured", "featured"], ["women"]]) {
    assert.deepEqual(shelfOrder({ mobile }, "mobile"), keys);
  }
  assert.deepEqual(shelfOrder({ desktop: ["brands", "featured"] }, "desktop"), ["brands", "featured"]);
});

import { promotionReport } from "../src/utils/promotionReport.js";

test("promotion exports avoid spreadsheet formulas and omit customer and supplier details", () => {
  const file = promotionReport([{ name: " =A1", brand: 'Studio "One"', status: "active",
    placements: ["brand", "home"], metrics: { impressions: 20, clicks: 1 }, supplierSecret: "hidden" }]);
  assert.ok(file.includes("' =A1"));
  assert.ok(file.includes('Studio ""One""'));
  assert.ok(file.includes('"5.00%"'));
  assert.ok(!file.includes("hidden"));
});

test("restoring a legacy layout preserves order and does not silently publish extra sections", () => {
  const rows = keys.slice(0, 6).reverse().map(id => ({id, enabled: true}));
  const form = readLayout({ desktop: rows, mobile: rows });
  assert.equal(form.mobile[0].id, "need");
  assert.equal(form.mobile.filter(row => row.enabled).length, 6);
  form.style = { ribbon: "Run club", palette: "berry", rotate: true };
  assert.deepEqual(readLayout(layoutBody(form, 18)), form);
  form.style.ribbon = "99% off";
  assert.throws(() => layoutBody(form, 19));
});
