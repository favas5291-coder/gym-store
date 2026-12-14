import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const code = await fs.readFile(new URL("../src/services/reviewApi.js", import.meta.url), "utf8");
const api = await import("data:text/javascript;base64," +
  Buffer.from(code.replace("import.meta.env.VITE_API_URL", '"https://example.invalid/api"')).toString("base64"));

test("public reviews use a simple request and brand pagination keeps photo filters", async context => {
  const requests = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({url, options});
    return Response.json({reviews:[], brand:{source:"Original", count:1, rating:2}});
  });
  const result = await api.getReviews("tee");
  assert.equal(result.reviews.length, 0);
  assert.equal(result.brand.rating, 2);
  assert.equal(requests[0].url, "https://example.invalid/api/products/tee/reviews");
  assert.deepEqual(requests[0].options.headers, {Accept:"application/json"});
  await api.getReviews("tee", undefined, null, 2, true);
  assert.match(requests[1].url, /reviews\?brandPage=2&photos=1$/);
});
test("expired sessions retain public access without sending credentials twice", async context => {
  const requests = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({url, options});
    return requests.length === 1 ? Response.json({}, {status:401}) : Response.json({reviews:[]});
  });
  await api.getReviews("tee", undefined, "expired");
  assert.match(requests[0].url, /mine=1$/);
  assert.equal(requests[0].options.headers.Authorization, "Bearer expired");
  assert.equal(requests[1].options.headers.Authorization, undefined);
  assert.match(requests[1].url, /\/reviews$/);
});
test("report, helpful and media use exact escaped product and review identifiers", async context => {
  const sent = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    sent.push({url, options});
    return Response.json({success:true});
  });
  for (const action of ["report","helpful","undo"]) {
    await api.reviewAction("product/test", "review/1", "example", action);
    const { url, options } = sent.at(-1);
    assert.match(url, /product%2Ftest\/reviews\/review%2F1$/);
    assert.equal(options.method, "POST");
    assert.deepEqual(JSON.parse(options.body), {action});
    assert.equal(options.headers.Authorization, "Bearer example");
    assert.equal(api.reviewPhoto("product/test","review/1"), url + "/photo");
  }
});
