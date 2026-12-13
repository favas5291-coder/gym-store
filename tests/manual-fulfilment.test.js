import assert from "node:assert/strict";
import test from "node:test";
import {
  purchaseDraft,
  purchaseQuery,
  purchaseUpdate,
  productLink,
} from "../src/utils/manualFulfilment.js";

const line = {
  id: "example",
  version: 2,
  sourcePrice: 1699,
  unitPrice: 1799,
  deliveryText: "Private address",
  sourceUrl: "https://example.com/product?variant=123",
  status: "Awaiting purchase",
  allowedStatuses: ["Awaiting purchase", "Purchased"],
};
test("a manual purchase sends only its mutable receipt details and the current record version", () => {
  const draft = purchaseDraft(line);
  assert.equal(draft.status, "Purchased");
  assert.throws(() => purchaseUpdate(line, draft), /order number/);
  Object.assign(draft, {
    supplierOrderNumber: " test ",
    purchaseAmount: "1699",
    shippingCost: "0",
    expenses: "26.10",
    sourcePrice: 99,
    unitPrice: 0,
    version: 9,
  });
  assert.deepEqual(purchaseUpdate(line, draft), {
    version: 2,
    status: "Purchased",
    supplierOrderNumber: "test",
    purchaseAmount: 1699,
    shippingCost: 0,
    expenses: 26.1,
  });
  for (const price of ["0", "-1", "NaN", "4.201", "1e3"])
    assert.throws(() =>
      purchaseUpdate(line, { ...draft, purchaseAmount: price }),
    );
  assert.throws(
    () => purchaseUpdate(line, { ...draft, status: "Shipped" }),
    /Refresh/,
  );
});

test("shipping updates protect the receipt and validate the courier URL, dates and tracking details", () => {
  const purchased = {
    ...line,
    status: "Purchased",
    supplierOrderNumber: "777",
    purchaseAmount: 1599,
    allowedStatuses: ["Purchased", "Shipped"],
  };
  const draft = purchaseDraft(purchased);
  assert.deepEqual(purchaseUpdate(purchased, draft), {
    version: 2,
    status: "Purchased",
  });
  draft.status = "Shipped";
  assert.throws(() => purchaseUpdate(purchased, draft), /courier/);
  Object.assign(draft, {
    courier: "Courier",
    dispatchDate: "2026-12-13",
    trackingNumber: "123",
    expectedDeliveryDate: "2026-12-11",
  });
  assert.throws(() => purchaseUpdate(purchased, draft), /before|earlier/);
  draft.expectedDeliveryDate = "2026-12-20";
  draft.trackingUrl = "javascript:alert(1)";
  assert.throws(() => purchaseUpdate(purchased, draft), /HTTPS/);
  draft.trackingUrl = "https://courier.example.com/track/123";
  assert.deepEqual(purchaseUpdate(purchased, draft), {
    version: 2,
    status: "Shipped",
    courier: "Courier",
    dispatchDate: "2026-12-13",
    trackingNumber: "123",
    expectedDeliveryDate: "2026-12-20",
    trackingUrl: draft.trackingUrl,
  });
});
test("only secure external product links retain their exact matching option", () => {
  for (const v of [
    "",
    null,
    "http://example.com",
    "https://owner:pass@example.com",
    "javascript:alert(1)",
    "/orders",
  ])
    assert.equal(productLink(v), "");
  assert.equal(productLink(line.sourceUrl), line.sourceUrl);
});
test("admin order lookup defaults to all statuses when opened by order reference", () => {
  const parse = (q) =>
    Object.fromEntries(purchaseQuery(new URLSearchParams(q)));
  assert.deepEqual(parse("filter=constructor&page=-3"), {
    filter: "open",
    page: "1",
  });
  assert.deepEqual(parse("orderId=GD21&phone=123"), {
    filter: "all",
    page: "1",
    orderId: "GD21",
  });
  assert.deepEqual(parse("page=2&filter=urgent"), {
    filter: "urgent",
    page: "2",
  });
});
