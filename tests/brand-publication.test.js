import test from "node:test";
import assert from "node:assert/strict";
import {
  canActivateListings,
  importProblems,
  observedStock,
  listingProgress,
  primaryAction,
  publicationAction,
} from "../src/utils/brandPublication.js";

test("live activation relies on saved permissions independently of MRP previews", () => {
  const saved = {
    id: "brand", revision: 0, autoPublish: true, releaseWhenReady: true,
    repairEnabled: true, contentApproved: true, syncStock: true, syncPrice: true,
  };
  assert.equal(canActivateListings(saved), true);
  assert.equal(canActivateListings({ ...saved, mrpDraftStatus: "complete" }), true);
  assert.equal(canActivateListings({ ...saved, revision: -1 }), false);
  assert.equal(canActivateListings({ ...saved, contentApproved: "false" }), false);
  for (const key of Object.keys(saved)) {
    assert.equal(canActivateListings({ ...saved, [key]: undefined }), false, key);
  }
  for (const key of ["paused", "awaitingPublication"]) {
    assert.equal(canActivateListings({ ...saved, [key]: true, mrpDraftStatus: "complete" }), false, key);
  }
});

test("activation progress distinguishes a live job from a preview scan", () => {
  const job = { mode: "activate", existingOnly: true, expected: 90, discovered: 0, status: "queued" };
  assert.equal(listingProgress(job, {}).stage, "Queued");
  assert.deepEqual(listingProgress({ ...job, status: "running", discovered: 9 }, {}), {
    label: "Verifying and activating eligible products…",
    checked: 9, expected: 90, percent: 10, stage: "Checking prices and stock on approved listings",
  });
});

const blocked = { published: false, issues: ["Supply verified MRP"] };
test("supplier inventory includes preview products independently of ordering holds", () => {
  assert.deepEqual(observedStock([
    { ...blocked, stock: "in" },
    { ...blocked, stock: "out" },
    { stock: "partial", published: true },
    { ...blocked, stock: "unknown" }, { stock: null },
  ]), { in: 1, out: 1, partial: 1, unknown: 2 });
});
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
const next = (p, extra = {}) =>
  primaryAction({ plan: p, operation: publicationAction(p, form), ...extra });
test("requests never control publication, and one approval covers waiting items", () => {
  const p = { ...preview, published: 1 };
  for (const reply of ["none", "waiting", "received"]) {
    const operation = publicationAction(p, form, [], "", true);
    assert.equal(operation.submit, true);
    assert.deepEqual(next(p, { missing: 89, operation, reply }).slice(0,2), ["publish", "Publish All Products to Store"]);
    assert.equal(next(p, { missing: 89, operation, reply, enrolled:true })[0], "mrp-setup");
  }
  assert.equal(
    next(p, { missing: 89, active: "Publishing Products…" })[0],
    "busy",
  );
  assert.equal(next(p, { missing: 89, paused: true })[0], "advanced");
  assert.equal(next(p, { missing: 89, pending: true })[0], "mrp-setup");
  assert.equal(next(p, { missing: 89, changed: true })[0], "save");
});
test("eligible rows publish first while isolated retries and supplier holds stay distinct", () => {
  const p = {
    ...preview,
    candidates: 1,
    published: 1,
    rows: [published, blocked, { issues: [] }],
  };
  assert.deepEqual(next(p, { missing: 1 }).slice(0, 2), [
    "publish",
    "Publish All Products to Store",
  ]);
  const retry = { ...preview, catalogue: { retryable: 3 } };
  assert.equal(next(retry)[1], "Publish All Products to Store");
  assert.equal(publicationAction(retry, form).submit, true);
  assert.equal(
    publicationAction({ ...retry, liveChange: true }, form).submit,
    false,
  );
});
test("show completion only after checking every public product", () => {
  const p = { ...preview, published: 1, rows: [published] };
  assert.equal(next(p)[0], "busy");
  assert.equal(next(p, { verified: { offline: true } })[0], "reload");
  assert.equal(next(p, { verified: { count: 0, total: 1 } })[0], "reload");
  assert.equal(next(p, { verified: { count: 1, total: 1 } })[0], "store");
  assert.equal(next({ ...p, rows: [], published: 0 })[0], "advanced");
});
test("job progress uses only the current run's confirmed total", () => {
  const run = {
    status: "running",
    mode: "import",
    discovered: 10,
    expected: 30,
  };
  assert.deepEqual(listingProgress(run, {}), {
    label: "Publishing Products…",
    stage: "Processing the catalogue",
    checked: 10,
    expected: 30,
    percent: 33,
  });
  for (const expected of [null, undefined, 0, 9]) {
    const result = listingProgress({ ...run, expected }, { total: 100 });
    assert.equal(result.percent, null);
    assert.equal(result.expected, null);
    assert.equal(result.checked, 10);
  }
});
test("distinguish queued, paused, recovering, saved product and private checks", () => {
  const run = { status: "queued", mode: "publish", existingOnly: true };
  assert.equal(listingProgress(run, {}).stage, "Queued");
  assert.equal(listingProgress(run, { paused: true }).stage, "Paused");
  assert.equal(
    listingProgress({ ...run, discovered: 5 }, {}).stage,
    "Rechecking saved products",
  );
  assert.equal(
    listingProgress(
      { ...run, status: "partial", attempts: 1, scanError: "check failed" },
      {},
    ).stage,
    "Waiting to retry",
  );
  assert.equal(
    listingProgress({ mode: "prepare" }, { mrpDraftStatus: "pending" }).label,
    "Verifying MRPs",
  );
});

test("approved display-only candidates can be published even after prior auto-release was enabled", () => {
  const pending = { ...blocked, previewCandidate: true };
  const plan = { ...preview, ready: true, published: 1, rows: [published, ...Array(89).fill(pending)] };
  const action = publicationAction(plan, { ...form, releaseWhenReady: true });
  assert.equal(action.previews, 89);
  assert.equal(action.submit, true);
  assert.equal(next(plan, { operation: action, enrolled: true, missing: 89 })[0], "publish");
  plan.rows = [published, ...Array(89).fill({ ...pending, catalogueOnly: true })];
  assert.equal(next(plan, { verified: { count: 90, total: 90, previews: 89 } })[0], "store");
  assert.equal(publicationAction(plan, form).previews, 0);
});

test("an exhausted connection opens the brand feed, active discovery waits", () => {
  const args = {plan:{rows:[]}, operation:{}, connectionRequired:true};
  assert.equal(primaryAction(args)[0], "catalogue-connection");
  assert.equal(primaryAction({...args,active:"Checking"})[0], "busy");
  assert.match(listingProgress({mode:"sync",discoveryMethod:"sitemap",status:"queued"},{}).stage,/sitemap/);
});

test("sitemap progress counts skipped addresses separately from saved listings", () => {
  const progress=listingProgress({discovered:3,discoverySkipped:2,expected:10,discoveryMethod:"sitemap",mode:"sync"},{awaitingPublication:true});
  assert.equal(progress.checked,5);
  assert.equal(progress.percent,50);
  assert.equal(progress.label,"Importing Products…");
});

test("missing product endpoints remain visible during discovery and after a stopped import", () => {
  const job = {
    mode: "sync", active: true, discoveryMethod: "sitemap", discovered: 0,
    discoverySkipped: 9, discoveryReasons: { http404: 9 }, expected: 321, failed: 0,
  };
  assert.equal(listingProgress(job, {}).checked, 9);
  assert.equal(importProblems(job), "9 sitemap entries skipped because product data was unavailable (404)");
  const stopped = { ...job, active: false, status: "connection-required",
    discoverySkipped: 318, discoveryReasons: { http404: 318 } };
  assert.equal(listingProgress(stopped, {}).checked, 318);
  assert.match(importProblems(stopped), /318 sitemap entries skipped/);
  assert.doesNotMatch(importProblems(stopped), /321|0 failed/);
});

test("discovery skips, product failures and unchanged listings are different outcomes", () => {
  assert.equal(importProblems(null), "");
  assert.equal(importProblems({ failed: 0, skipped: 27 }), "");
  assert.equal(importProblems({ failed: 2 }), "2 product checks failed");
  assert.equal(importProblems({ discoverySkipped: 1 }), "1 sitemap entry skipped");
  assert.equal(
    importProblems({
      skipped: 14, discoverySkipped: 4,
      discoveryReasons: { policy: 1, priceMismatch: 2, specialProduct: 1 },
      failed: 1,
    }),
    "4 sitemap entries skipped · 1 excluded by site policy, 1 with unsupported product types, 2 with conflicting prices · 1 product check failed",
  );
});

test("public previews still route to a brand-level price source or a received supplier reply", () => {
  const plan = {
    ...preview, ready: true, published: 1,
    rows: [published, ...Array(89).fill({ ...blocked, catalogueOnly: true })],
  };
  const verified = { count: 90, total: 90, previews: 89 };
  const operation = publicationAction(plan, { ...form, releaseWhenReady: true });
  const args = {
    verified, operation, missing: 89, enrolled: true,
    issue: { id: "mrp-setup", title: "Verified MRP needed", cta: "Connect MRP source" },
  };
  const [task, caption, reason, hint] = next(plan, args);
  assert.equal(task, "mrp-setup");
  assert.equal(caption, "Add Verified Prices");
  assert.match(reason, /89 products need .*MRP.*before customers can order/);
  assert.match(hint, /automatically rechecks supported official product pages/);
  assert.match(next(plan, { ...args, syncPrice: false })[3], /Price sync is off/);
  assert.equal(next(plan, { ...args, reply: "waiting" })[1], caption);
  assert.deepEqual(next(plan, { ...args, reply: "received" }).slice(0, 2),
    ["mrp-setup", "Review Supplier Prices"]);
  assert.equal(next(plan, { ...args, reply: "received", pending: true })[1], "Check Price Source");
  assert.equal(next(plan, { ...args, enrolled: false })[0], "publish");
  assert.equal(next(plan, { ...args, changed: true })[0], "publish");
});

test("verified storefront visibility never hides retries, supplier setup, or other blocking checks", () => {
  const plan = {
    ...preview,
    rows: [{ published: false, catalogueOnly: true, issues: ["Refresh original stock"] }],
  };
  const verified = { count: 1, total: 1, previews: 1 };
  const retry = { ...plan, catalogue: { retryable: 1 }, liveChange: true };
  assert.equal(next(retry, { verified })[0], "publish");
  assert.equal(publicationAction(retry, form).submit, false);
  assert.equal(publicationAction(retry, form, [], "current").submit, true);
  for (const [id, expected] of [
    ["supplier", "supplier"], ["terms", "terms"], ["review", "product-review"],
    ["advanced", "advanced"], ["fix", "fix"], ["mrp-setup", "mrp-setup"],
  ]) {
    const issue = { id, cta: "Review " + id, title: "Check " + id };
    const action = next(plan, { verified, issue, missing: 1, enrolled: true });
    assert.deepEqual(action.slice(0, 2), [expected, issue.cta]);
  }
});
