import test from "node:test";
import assert from "node:assert/strict";
import {
  supplierCsv,
  reviewPrices,
  refreshedRequest,
  requestStatus,
} from "../src/utils/supplierRequest.js";
import { readSheet } from "../src/utils/supplierSheet.js";
const rows = [
  {
    key: "p_1",
    name: "=shirt",
    url: "https://brand.example/p",
    image: "https://brand.example/p.jpg",
    variants: [
      {
        key: "v_1",
        sku: "shirt-s",
        color: "Black",
        size: "S",
        option: "Black S",
      },
      {
        key: "v_2",
        sku: "shirt-m",
        color: "Black",
        size: "M",
        option: "Black M",
      },
    ],
  },
];
test("a supplier spreadsheet reimports by variant ID without applying a neighbouring price", async () => {
  const csv = supplierCsv(rows);
  assert.match(csv, /"'=shirt"/);
  assert.match(
    csv,
    /"Black","S","https:\/\/brand.example\/p","https:\/\/brand.example\/p.jpg"/,
  );
  const file = {
    name: "supplier.csv",
    text: async () => csv.replace(/,""$/, ',"599"'),
  };
  assert.equal(await readSheet(file, rows), "v_2,599");
});
test("supplier review preserves admin drafts and refuses reassigned variants or existing prices", () => {
  const reply = { rows, answers: "v_1,599\nv_2,699" };
  const preview = reviewPrices(reply, rows, "v_1,899");
  assert.equal(preview.skipped, 1);
  assert.equal(preview.text, "v_1,899\nv_2,699");
  const second = reviewPrices(reply, rows, preview.text);
  assert.equal(second.previewed, 1);
  assert.equal(second.skipped, 1);
  assert.equal(second.lines.length, 0);
  const matched = structuredClone(rows);
  matched[0].variants[0].mrp = 599;
  assert.equal(reviewPrices(reply, matched, "").covered, 1);
  for (const patch of [{ sku: "new" }, { option: "Black M" }, { mrp: 499 }]) {
    const changed = structuredClone(rows);
    Object.assign(changed[0].variants[0], patch);
    assert.equal(reviewPrices(reply, changed, "").text, "v_2,699");
  }
  assert.equal(reviewPrices(reply, [...rows, ...rows], "").text, "");
  assert.equal(
    reviewPrices(reply, [{ ...rows[0], mrpExempt: true }], "").text,
    "",
  );
  assert.equal(reviewPrices(reply, rows, "p_1,899").text, "p_1,899");
});

test("only a matching unexpired request retains the newly issued link", () => {
  const initial = { requestId: "123", token: "private" };
  const pending = refreshedRequest(initial, { requestId: "123" });
  assert.equal(requestStatus(null), "none");
  assert.equal(requestStatus(pending), "waiting");
  assert.equal(pending.token, "private");
  for (const changed of [
    { requestId: "123", submittedAt: "2026-12-13" },
    { requestId: "123", changed: true },
    { requestId: "456" },
    null,
  ])
    assert.equal(refreshedRequest(initial, changed)?.token, undefined);
});

test("one supplier approval keeps conflicts out and distinguishes reviewed from pending prices", () => {
  const reply = {
    rows,
    answers: "v_1,599\nv_2,699",
    submittedAt: "2026-12-13",
  };
  const preview = reviewPrices(reply, rows, "v_1,899");
  assert.equal(requestStatus(reply, preview), "received");
  assert.equal(preview.conflicts[0].prior, "899");
  assert.equal(preview.conflicts[0].value, "599");
  assert.equal(preview.lines[0].key, "v_2");
  const decided = reviewPrices(reply, rows, preview.text);
  assert.equal(requestStatus(reply, decided), "previewed");
  const changed = structuredClone(rows);
  changed[0].variants[1].mrp = 499;
  const conflict = reviewPrices(reply, changed, preview.text);
  assert.equal(conflict.conflicts.length, 2);
  assert.equal(conflict.previewed, 0);
  assert.equal(requestStatus(reply, conflict), "received");
});
