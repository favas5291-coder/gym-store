import test from "node:test";
import assert from "node:assert/strict";
import { expenseReceipt, purchasingPolicy, formatPaise, purchaseStatus } from "../src/utils/operations.js";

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
