import test from "node:test";
import assert from "node:assert/strict";
import { template, matchRows, readSheet, evidenceRows, filterEvidence } from "../src/utils/supplierSheet.js";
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

test("the request preview reads only the server export, preserving exact identifiers, colour and size", () => {
  const csv = [
    "Brand,Product ID,Variant ID,SKU,Product,Colour,Size,URL,Currency,MRP",
    'Fixture,p_5,v_0002,000123,"Bold Arc, Oversized",Black,XS,https://example.org/shirt,INR,',
    "Fixture,p_5,v_0003,000124,Bold Arc,Black,S,,INR,",
    "Fixture,p_6,v_0004,000125,Bold Arc,Blue,S,,INR,",
  ].join("\r\n");
  const options = evidenceRows(csv, 3);
  assert.equal(options.length, 3);
  assert.equal(filterEvidence(options, "bold BLACK", "S")[0].variantId, "v_0003");
  assert.equal(filterEvidence(options, "black", "S").length, 1);
  assert.equal(filterEvidence(options, "v_0002", "")[0].sku, "000123");
  assert.equal(filterEvidence(options, "000123", "XS")[0].name, "Bold Arc, Oversized");
  assert.equal(filterEvidence(options, "blue", "XS").length, 0);
  assert.equal(filterEvidence(options, "example.org", "").length, 0);
  assert.equal(evidenceRows(csv, 4), null);
  assert.equal(evidenceRows(csv.replace("SKU", "Price"), 3), null);
  assert.equal(evidenceRows(csv + "1199", 3), null);
  assert.equal(evidenceRows(csv.replace("INR", "USD"), 3), null);
});

test("barcode evidence is searchable and must agree with the exact variant on import", async () => {
  const csv = [
    "Brand,Product ID,Variant ID,SKU,Product,Colour,Size,URL,Barcode,Currency,MRP",
    "Example,p_123,v_789,B,Shirt,Black,S,,,INR,",
    "Example,p_123,v_456,A,Shirt,Black,M,,00012345600012,INR,",
  ].join("\r\n");
  const options = evidenceRows(csv, 2);
  assert.equal(options[0].barcode, "");
  assert.equal(options[1].barcode, "00012345600012");
  assert.equal(filterEvidence(options, "black 00012345600012", "M")[0].variantId, "v_456");
  assert.equal(evidenceRows(csv.replace("00012345600012", "=1+2"), 2), null);
  assert.equal(evidenceRows(csv.replace("Barcode", "Price"), 2), null);
  const catalogue = [{ ...rows[0], variants: [
    { ...rows[0].variants[0], barcode: "00012345600012" }, rows[0].variants[1],
  ] }];
  const upload = value => readSheet({ name:"prices.csv", text: async () => value + "1199" }, catalogue);
  assert.equal(await upload(csv), "v_456,1199");
  await assert.rejects(upload(csv.replace("00012345600012", "12345600012")), /Unmatched/);
  assert.throws(() => matchRows([
    ["Variant ID","Barcode","EAN","MRP"], ["v_456","00012345600012","12345600012",1199],
  ], catalogue), /Unmatched/);
});

test("shared MRP uploads only cover matched current variant IDs", () => {
  const h = ["Product ID","URL","Currency","MRP for all variants (INR)"];
  const url = "https://brand.example/hoodie";
  const source = { ...rows[0], url, variants: rows[0].variants.map(v=>({...v,verificationStatus:"missing"})) };
  const line = ["p_123",url,"INR","1299"];
  assert.equal(matchRows([h,line,["p_777","","INR",""]],[source]),"v_456,1299\nv_789,1299");
  for (const bad of [[...h,"SKU"],["Product ID","Size","Currency",h[3]]])
    assert.throws(()=>matchRows([bad,line],[source]));
  for (const bad of [[...line,"M"],["p_123",url,"USD",100],["p_123",url+"?variant=456","INR",100],["p_123",url,"INR","=100"]])
    assert.throws(()=>matchRows([h,bad],[source]));
  for (const v of [{mrp:999},{verificationStatus:"conflict"},{key:"v_789"}])
    assert.throws(()=>matchRows([h,line],[{...source,variants:[{...source.variants[0],...v},source.variants[1]]}]));
  assert.throws(()=>matchRows([h,line,line],[source]));
});
