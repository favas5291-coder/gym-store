import test from "node:test";
import assert from "node:assert/strict";
import { publicationAction } from "../src/utils/brandPublication.js";

const blocked = { published: false, issues: ["Supply verified MRP"] };
const published = { published: true, issues: [] };
const preview = {
  token: "current",
  candidates: 0,
  rows: [published, ...Array(89).fill(blocked)],
};
const form = { autoPublish: true };

test("an active listing does not enable a publish button for 89 unresolved products", () => {
  const action = publicationAction(preview, form);
  assert.equal(action.submit, false);
  assert.equal(action.count, 0);
  assert.equal(action.waiting, 89);
  assert.equal(action.releasing, false);
  assert.equal(
    publicationAction(preview, { ...form, releaseWhenReady: true }).submit,
    true,
  );
  assert.equal(
    publicationAction(preview, { autoPublish: false, releaseWhenReady: true })
      .submit,
    false,
  );
});
test("partial publishing respects selections, live change approval and the current preview", () => {
  const plan = {
    ...preview,
    candidates: 2,
    rows: [blocked, published, { issues: [] }, { issues: [] }],
    liveChange: true,
  };
  assert.equal(publicationAction(plan, form).submit, false);
  assert.equal(publicationAction(plan, form, [], "stale").submit, false);
  const action = publicationAction(plan, form, [], "current");
  assert.equal(action.submit, true);
  assert.equal(action.count, 2);
  assert.equal(action.waiting, 1);
  const selected = publicationAction(
    plan,
    { ...form, releaseWhenReady: true },
    ["id"],
    "current",
  );
  assert.equal(selected.count, 1);
  assert.equal(selected.releasing, false);
});
test("no pending products or absent preview never start a job", () => {
  const approved = { ...form, releaseWhenReady: true };
  assert.equal(publicationAction(null, approved).submit, false);
  assert.equal(
    publicationAction({ ...preview, rows: [published] }, approved).submit,
    false,
  );
});
