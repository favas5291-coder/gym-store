import assert from "node:assert/strict";
import test from "node:test";
import {
  purchaseDraft,
  purchaseQuery,
  purchaseUpdate,
  productLink,
  purchaseLink, optionText, problemStatuses,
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

test("only the assigned admin can use a matching, current brand link", () => {
  const purchase = {
    ...line,
    assignedToMe: true,
    sourceDomain: "example.com",
    variantId: "123",
  };
  assert.equal(purchaseLink(purchase), line.sourceUrl);
  assert.equal(purchaseLink({ ...purchase, variantId: "gid://shopify/ProductVariant/123" }), line.sourceUrl);
  for (const override of [
    { assignedToMe: false },
    { receiptOnly: true },
    { purchasedAt: "2026-11-01" },
    { allowedStatuses: ["Supplier stock issue"] },
    { sourceDomain: null },
    { version: undefined },
    { sourceUrl: "https://example.com/product?variation_id=321" },
    { sourceUrl: "https://other.example.com/item?variant=123" },
    { sourceUrl: "https://example.com/product?variant=321" },
    { sourceUrl: "https://example.com/product?variant=123&variant=321" },
    { sourceUrl: "https://example.com/product?access_token=X" },
    { sourceUrl: "https://example.com/product?orderId=001" },
    { sourceUrl: "https://example.com:432/product" },
  ]) assert.equal(purchaseLink({ ...purchase, ...override }), "");
  const flavour = { ...purchase, sourceUrl: "https://example.com/whey?weight=500g&flavour=cocoa",
    size: "500 g", sizeLabel: "Weight", color: "Cocoa", colorLabel: "Flavour", quantity: 2 };
  assert.equal(purchaseLink(flavour), flavour.sourceUrl);
  assert.equal(optionText(flavour), "Weight · 500 g / Flavour · Cocoa / Qty 2");
});

test("problem reporting only offers permitted transitions", () => {
  assert.deepEqual(problemStatuses(line), []);
  assert.deepEqual(problemStatuses({
    allowedStatuses: ["Purchased", "Supplier stock issue", "Cancellation requested", "Shipped"],
  }), ["Supplier stock issue", "Cancellation requested"]);
});

test("a receipt after stock changes requires confirmation and preserves the version", () => {
  const item = { ...line, receiptOnly: true, allowedStatuses: ["Purchased"] };
  const draft = {
    ...purchaseDraft(item), supplierOrderNumber: "LAST-UNIT", purchaseAmount: "799",
  };
  assert.throws(() => purchaseUpdate(item, draft), /existing supplier receipt/);
  assert.deepEqual(purchaseUpdate(item, { ...draft, receiptConfirmed: true }), {
    version: 2, status: "Purchased", receiptConfirmed: true,
    purchaseAmount: 799, supplierOrderNumber: "LAST-UNIT",
  });
});
