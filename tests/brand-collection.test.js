import test from "node:test";
import assert from "node:assert/strict";
import { publicProductRoute } from "../src/utils/publicProductRoute.js";
import { filterProducts, productDepartment } from "../src/utils/catalog.js";

test("brand pages use bounded slices, retaining full-index filters and literal comma names", () => {
  const path = (search) => publicProductRoute("/shop", search, {});
  assert.equal(
    path("?brand=COITONIC&page=8"),
    "/products?view=cards&limit=12&brand=COITONIC&page=8",
  );
  assert.equal(
    path("?brandKey=Spice%2C+Ltd"),
    "/products?view=cards&limit=12&brand=Spice%2C+Ltd",
  );
  assert.equal(path("?page=2"), "/products?view=cards&limit=12&page=2");
  assert.equal(path("?page=1"), "/products?view=cards&limit=12");
  assert.equal(path("?page=999999"), "/products?view=cards&limit=12&page=10000");
  for (const search of [
    "?brand=One,Two",
    "?brand=One&brand=Two",
    "?brand=One&search=hat",
    "?brand=One&availability=in-stock",
    "?brand=One&sort=price-low",
    "?brand=One&gender=Men",
  ]) {
    assert.equal(path(search), "/products");
  }
});

test("imported caps belong in Accessories and name matches do not merge different garments", () => {
  const products = [
    "Caps",
    "Jackets",
    "Skorts",
    "Jewellery",
    "Compression T-shirt",
    "Compression T-shirt",
  ].map((category, id) => ({
    category,
    id: String(id),
    name: category,
    brand: id % 2 ? "COITONIC" : "Coitonic",
    gender: id === 4 ? "men" : id === 5 ? "women" : "unisex",
    price: 499,
    stock: 3,
  }));
  assert.deepEqual(products.map(productDepartment), [
    "accessories",
    "workout",
    "workout",
    "accessories",
    "workout",
    "workout",
  ]);
  const search = (query) =>
    filterProducts(products, "brand=COITONIC&" + query).map((p) => p.id);
  assert.deepEqual(search("department=accessories"), ["0", "3"]);
  assert.deepEqual(search("gender=Men"), ["4"]);
  assert.deepEqual(search("gender=Women"), ["5"]);
  assert.equal(search("").length, 6);
});

test("shop available products requires stock and price on the same eligible selection across brands", () => {
  const item = { id: "one", name: "Tank", brand: "One", price: 699, stock: 2,
    colors: ["Black"], sizes: ["S", "M"], variants: { Black: { S: 1, M: 1 } },
    variantPrices: [{ size: "M", color: "Black", customerUnitAmount: 79900 }] };
  const held = [{ catalogueOnly: true }, { purchasable: false }, { purchaseEligible: false },
    { delivery: { available: false } }, { variantPrices: [], price: null },
    { variants: { Black: { S: 1, M: 0 } } }];
  const all = [item, ...held.map((flag, i) => ({ ...item, ...flag, id: String(i) }))];
  const options = query => filterProducts(all, "availability=in-stock" + query).map(p => p.id);
  assert.deepEqual(options(""), ["one"]);
  assert.deepEqual(options("&size=S"), []);
  assert.deepEqual(options("&size=M&minPrice=750"), ["one"]);
  assert.deepEqual(options("&size=M&maxPrice=750"), []);
});
