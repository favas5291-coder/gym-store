import test from "node:test";
import assert from "node:assert/strict";
import { expenseReceipt, purchasingPolicy, formatPaise, purchaseStatus, fetchReport, roleStatus } from "../src/utils/operations.js";

const draft = {
  perOrderPaise: "999.01",
  dailyPaise: "2000",
  minContributionPaise: "0.29",
  maxShippingPaise: "0",
  expensesPaise: "30.1",
  approved: true,
};

test("purchasing limits convert exact decimals only and exclude extraneous fields", () => {
  assert.deepEqual(purchasingPolicy({ ...draft, liveEnabled: true }), {
    enabled: true,
    approved: true,
    perOrderPaise: 99901,
    dailyPaise: 200000,
    minContributionPaise: 29,
    maxShippingPaise: 0,
    expensesPaise: 3010,
  });
  assert.equal(formatPaise(100000), "₹1,000");
  assert.equal(formatPaise(0), "₹0");
  assert.equal(formatPaise(null), "Unconfirmed");
  assert.equal(formatPaise(1.2), "Unconfirmed");
});
test("a spending policy requires a complete budget and an explicit attestation", () => {
  for (const value of [null, "", " ", "1e3", "0.001", "-1", "10000000.01", "NaN"])
    assert.throws(() => purchasingPolicy({ ...draft, expensesPaise: value }));
  for (const key of ["dailyPaise", "perOrderPaise", "minContributionPaise"])
    assert.throws(() => purchasingPolicy({ ...draft, [key]: "0" }));
  assert.throws(() => purchasingPolicy({ ...draft, dailyPaise: "999" }), /daily/);
  assert.throws(() => purchasingPolicy({ ...draft, approved: "true" }), /terms/);
});
test("spending approval does not imply a running worker", () => {
  const snapshot = { brands: [{ enabled: true }], liveEnabled: true };
  assert.equal(purchaseStatus(null), "Status unavailable");
  assert.equal(purchaseStatus({ ...snapshot, liveEnabled: false }), "Live spending off");
  assert.equal(purchaseStatus({ ...snapshot, paused: true }), "Paused");
  assert.equal(purchaseStatus(snapshot), "1 brand enabled");
});

test("recording expenses requires an eligible order, reference, explicit amounts and valid reimbursement", () => {
  const entry = { canConfirmExpenses: true, evidenceVersion: "abcd", purchases: 50000, shipping: 3000 };
  const draft = {
    gatewayPaise: "33.31",
    taxPaise: 0,
    returnShippingPaise: "0",
    otherPaise: "5",
    reimbursementPaise: 0,
    reference: "Invoice/723-2",
  };
  assert.deepEqual(expenseReceipt(draft, entry), {
    gatewayPaise: 3331,
    taxPaise: 0,
    returnShippingPaise: 0,
    otherPaise: 500,
    reimbursementPaise: 0,
    reference: "Invoice/723-2",
    evidenceVersion: "abcd",
  });
  assert.throws(() => expenseReceipt(draft, { ...entry, canConfirmExpenses: false }));
  assert.throws(() => expenseReceipt({ ...draft, reference: "" }, entry));
  assert.throws(() => expenseReceipt({ ...draft, taxPaise: "" }, entry));
  assert.throws(() => expenseReceipt({ ...draft, reimbursementPaise: "0.01" }, entry));
  assert.throws(() =>
    expenseReceipt({ ...draft, reimbursementPaise: "530.01" }, { ...entry, returned: true }),
  );
});

test("active roles require a recorded server signal", () => {
  for (const status of ["Active", "Processing"]) {
    assert.equal(roleStatus({ status }), "No recent signal");
    assert.equal(roleStatus({ status, heartbeat: "bad value" }), "No recent signal");
    assert.equal(roleStatus({ status, heartbeat: new Date().toISOString() }), status);
  }
  assert.equal(roleStatus({ status: "Off" }), "Off");
  assert.equal(roleStatus({}), "Unknown");
});

test("a lease deadline ends a processing signal even between report refreshes", () => {
  const heartbeat = "2026-12-16T09:00:00Z";
  const validUntil = "2026-12-16T09:00:39Z";
  for (const status of ["Processing", "Active", "Monitoring"]) {
    const role = { heartbeat, validUntil, status };
    assert.equal(roleStatus(role, Date.parse(validUntil) - 1), status);
    assert.equal(roleStatus(role, Date.parse(validUntil)), "No recent signal");
    assert.equal(roleStatus({ ...role, validUntil: "invalid" }), "No recent signal");
    assert.equal(roleStatus({ ...role, heartbeat: null }), "No recent signal");
  }
  assert.equal(roleStatus({ status: "Needs review", validUntil }, Infinity), "Needs review");
});

test("admin report requests validate input and reject missing, empty or mismatched files", async (t) => {
  const get = t.mock.method(globalThis, "fetch");
  const args = ["https://example.test/admin/", "demo-admin", "year", "pdf"];
  await assert.rejects(fetchReport(args[0], null, "year", "pdf"));
  await assert.rejects(fetchReport(args[0], args[1], "today", "html"));
  await assert.rejects(fetchReport(args[0], args[1], "../", "pdf"));
  assert.equal(get.mock.callCount(), 0);
  const headers = { "content-type": "application/pdf" };
  for (const response of [
    new Response("Not allowed", { status: 403, headers }),
    new Response("<html/>", { status: 200 }),
    new Response("", { headers }),
  ]) {
    get.mock.mockImplementationOnce(async () => response);
    await assert.rejects(fetchReport(...args));
  }
  get.mock.mockImplementationOnce(async () => new Response("%PDF-1.4", { headers }));
  assert.equal(await (await fetchReport(...args)).text(), "%PDF-1.4");
  const [url, settings] = get.mock.calls.at(-1).arguments;
  assert.equal(url, args[0] + "operations/export?period=year&format=pdf");
  assert.equal(settings.headers.Authorization, "Bearer demo-admin");
  assert.equal(settings.redirect, "error");
  assert.equal(settings.cache, "no-store");
});
