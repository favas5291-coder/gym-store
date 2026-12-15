import test from "node:test";
import assert from "node:assert/strict";
import { readCatalogue } from "../scripts/generate-sitemap.mjs";

const api = "https://shop.example/api";
const noWait = async () => {};

test("a sleepy product endpoint can recover during a build", async () => {
  const pauses = [];
  let count = 0;
  const data = {products:[{id:"1"}]};
  const result = await readCatalogue(api, async (url, options) => {
    assert.equal(url, api + "/products");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.equal(options.signal.aborted, false);
    count++;
    if (count === 1) throw new DOMException("Slow", "TimeoutError");
    if (count === 2) return new Response("busy", {status:503,headers:{"Retry-After":"14"}});
    return Response.json(data);
  }, ms => pauses.push(ms));
  assert.deepEqual(pauses, [5000, 14000]);
  assert.deepEqual(result, data);
});

test("never retry errors that need intervention or publish stale data", async () => {
  for (const response of [
    new Response("invalid JSON"), new Response("", {status:403}),
    new Response("", {status:429}), new Response("", {status:404}),
    new Response("", {status:503, headers:{"Retry-After":"200"}}),
    new TypeError("redirect"),
  ]) {
    let calls = 0;
    await assert.rejects(readCatalogue(api, async () => {
      calls++;
      if (response instanceof Error) throw response;
      return response;
    }, noWait));
    assert.equal(calls, 1);
  }
  let calls = 0;
  await assert.rejects(readCatalogue(api, async () => {
    calls++;
    if (calls === 1) throw new TypeError("network", {cause:{code:"ECONNRESET"}});
    return new Response("", {status:504});
  }, noWait), /HTTP 504/);
  assert.equal(calls, 3);
});
