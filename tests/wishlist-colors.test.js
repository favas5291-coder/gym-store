import test from "node:test";
import assert from "node:assert/strict";
import { importGuestShopping, shoppingKey } from "../src/utils/shopperStorage.js";
import { colorRows, savedColor, wishlistColors, wishlistColorsKey } from "../src/utils/wishlistColors.js";

test("only a live catalogue colour can be restored from a saved preference", () => {
  const cap = { id: "cap", colors: ["Brown", "Teal Blue"] };
  const rows = [{ id: "cap", color: "Teal Blue", image: "ignore", price: 1 }];
  const colors = wishlistColors(rows);
  assert.deepEqual(colorRows(colors), [{ id: "cap", color: "Teal Blue" }]);
  assert.equal(savedColor(cap, colors.get("cap")), "Teal Blue");
  assert.equal(savedColor({ ...cap, colors: ["Brown"] }, colors.get("cap")), null);
  assert.equal(savedColor({ id: "cap" }, "Brown"), null);
  assert.equal(savedColor(cap, "Teal"), null);
});

test("malformed, inherited object keys and unrelated preferences are ignored", () => {
  assert.equal(wishlistColors({ cap: "Brown" }).size, 0);
  const rows = [null, 3, "", { id: 7, color: [] }, { id: "cap", color: null }];
  for (const key of ["constructor", "prototype", "__proto__", "toString", " ", "a".repeat(201)]) {
    rows.push({ id: key, color: "Black" }, { id: "cap", color: key });
    assert.equal(savedColor({ colors: [key] }, key), null);
  }
  assert.equal(wishlistColors(rows).size, 0);
});

test("guest colours transfer only to the selected account, leaving the synced wishlist ID-only", (t) => {
  const data = new Map();
  const previous = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  t.after(() => { globalThis.localStorage = previous; });
  const user = { id: "account-1" };
  const scoped = shoppingKey(wishlistColorsKey, user);
  data.set("gymdrobe-wishlist", JSON.stringify(["cap", "shirt"]));
  data.set(wishlistColorsKey, JSON.stringify([{ id: "cap", color: "Black" }, { id: "shirt", color: "Blue" }]));
  data.set(scoped, JSON.stringify([{ id: "shirt", color: "White" }]));
  const transfers = [];
  const result = importGuestShopping(user, { onTransfer: change => transfers.push(change) });
  assert.deepEqual(result.pending, []);
  assert.deepEqual(transfers.map(change => change.after), [["cap", "shirt"]]);
  assert.deepEqual(JSON.parse(data.get(scoped)), [{ id: "cap", color: "Black" }, { id: "shirt", color: "White" }]);
  assert.equal(data.has(wishlistColorsKey), false);
  assert.equal(data.has(shoppingKey(wishlistColorsKey, { id: "account-2" })), false);
});
