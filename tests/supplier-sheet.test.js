import test from "node:test";
import assert from "node:assert/strict";
import { template, matchRows, readSheet } from "../src/utils/supplierSheet.js";
const rows = [
  {
    key: "p_123",
    name: "=example",
    variants: [
      { key: "v_456", sku: "A", option: "M" },
      { key: "v_789", sku: "B", option: "S" },
    ],
  },
];
test("supplier CSV template uses stable text identifiers and neutralises formulas", async () => {
  const text = template(rows);
  assert.ok(text.includes("'=example"));
  assert.ok(text.includes("v_789"));
  assert.equal(
    await readSheet(
      {
        name: "prices.csv",
        text: async () =>
          text.replace(/,""(?=\r?\n)/, ',"1000"').replace(/,""$/, ',"800"'),
      },
      rows,
    ),
    "v_456,1000\nv_789,800",
  );
});
test("sparse sheets match by product, variant or unique SKU and reject conflicting rows", () => {
  assert.equal(
    matchRows(
      [
        ["SKU", "MRP"],
        ["A", "₹999"],
      ],
      rows,
    ),
    "v_456,999",
  );
  assert.equal(
    matchRows(
      [
        ["Product ID", "MRP"],
        ["123", "500"],
      ],
      rows,
    ),
    "p_123,500",
  );
  for (const input of [
    [
      ["SKU", "MRP"],
      ["A", 1],
      ["A", 2],
    ],
    [
      ["Variant ID", "SKU", "MRP"],
      ["789", "A", 1],
    ],
    [
      ["SKU", "MRP"],
      ["Z", 999],
    ],
    [
      ["SKU", "MRP"],
      ["A", "=100"],
    ],
    [
      ["SKU", "Compare at"],
      ["A", 1000],
    ],
  ])
    assert.throws(() => matchRows(input, rows));
});
test("match supplier barcodes and normalized product links but refuse conflicting identifiers", () => {
  const catalogue = [
    {
      ...rows[0],
      url: "https://brand.example/hoodie",
      variants: [{ key: "v_S-2", barcode: "00210", sku: "S" }],
    },
  ];
  assert.equal(
    matchRows(
      [
        ["EAN", "MRP"],
        ["00210", "1499"],
      ],
      catalogue,
    ),
    "v_S-2,1499",
  );
  assert.equal(
    matchRows(
      [
        ["Product URL", "MRP"],
        ["https://brand.example/hoodie/?utm_source=partner", "1499"],
      ],
      catalogue,
    ),
    "p_123,1499",
  );
  assert.throws(() =>
    matchRows(
      [
        ["GTIN", "SKU", "MRP"],
        ["003", "S", "1499"],
      ],
      catalogue,
    ),
  );
  assert.throws(() =>
    matchRows(
      [
        ["GTIN", "Currency", "MRP"],
        ["00210", "USD", "99"],
      ],
      catalogue,
    ),
  );
});
