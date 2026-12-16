import test from "node:test";
import assert from "node:assert/strict";
import { observeStorefront, pageGroup, timingSample } from "../src/utils/storefrontVitals.js";

test("only known public shopping routes can report a label", () => {
  assert.equal(pageGroup("/shop", "?search=personal"), "search");
  assert.equal(pageGroup("/product/123", "?size=M"), "product");
  assert.equal(pageGroup("/checkout", "?mode=buy-now"), "checkout");
  for (const path of ["/admin/orders", "/orders/123", "/account", "/supplier", "/receipt/123"]) {
    assert.equal(pageGroup(path), null);
  }
});

test("layout windows, user input, slow interactions and unsupported metrics", () => {
  const sample = timingSample();
  const perf = {interactionCount: 50, getEntriesByType: () => []};
  assert.deepEqual(sample.result(perf, new Set()), {});
  sample.observe("layout-shift", [
    {startTime: 100, value: 0.04},
    {startTime: 500, value: 0.02},
    {startTime: 600, value: 0.5, hadRecentInput: true},
    {startTime: 2100, value: 0.03},
  ]);
  sample.observe("event", [
    {interactionId: 9, duration: 50}, {interactionId: 9, duration: 90},
    {interactionId: 10, duration: 80}, {duration: 400},
  ]);
  sample.observe("largest-contentful-paint", [{startTime: 800}, {startTime: 1110}]);
  const observed = new Set(["layout-shift"]);
  assert.deepEqual(sample.result(perf, observed), {LCP:1110, INP:80, CLS:0.06});
});

test("a consenting customer sends at most once without URLs, identifiers or credentials", async () => {
  const events = [];
  const browser = Object.assign(new EventTarget(), {
    location: {pathname: "/product/123", search: "?colour=Black"},
    matchMedia: () => ({matches: true}),
    performance: {getEntriesByType: () => [{ responseStart: 104.3 }]},
    PerformanceObserver: class { static supportedEntryTypes = []; },
    document: Object.assign(new EventTarget(), {visibilityState:"visible"}),
  });
  let granted = false;
  const start = () => observeStorefront({
    browser, endpoint: "/api/performance/vitals", allowed: () => granted,
    send: async (url, options) => events.push({url, options}),
  });
  const leave = () => browser.dispatchEvent(new Event("pagehide"));
  start();
  granted = true;
  leave();
  assert.equal(events.length, 0, "an opt-in applies only to a future visit");
  start();
  granted = false;
  browser.dispatchEvent(new Event("storage"));
  granted = true;
  leave();
  assert.equal(events.length, 0, "revoked consent discards the pending sample");
  start();
  browser.dispatchEvent(new Event("gymdrobe-document-end"));
  leave();
  assert.equal(events.length, 1);
  const [{url, options}] = events;
  assert.equal(url, "/api/performance/vitals");
  assert.equal(options.credentials, "omit");
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.deepEqual(JSON.parse(options.body), {page:"product", device:"mobile", metrics:{TTFB:104}});
});

test("sampled visits keep document, soft route, image and first batch separate and discard late or private events", () => {
  let now = 100, active = true, resource;
  const frames = [], responses = [];
  const browser = Object.assign(new EventTarget(), {
    location: { pathname: "/product/private-id", search: "", origin: "https://example.test" },
    matchMedia: () => ({matches: false}),
    performance: {now: () => now, getEntriesByType: () => [{responseStart:80}]},
    PerformanceObserver: class {
      static supportedEntryTypes = ["resource"];
      constructor(fn) { resource = fn; }
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: fn => frames.push(fn),
    document: Object.assign(new EventTarget(), {visibilityState:"visible"}),
  });
  function paint(time) { now = time; while (frames.length) frames.shift()(); }
  const start = () => observeStorefront({
    browser, endpoint: "/api/performance/vitals", allowed: () => active,
    send: async (url, options) => responses.push(JSON.parse(options.body)),
  });
  const append = start => browser.dispatchEvent(new CustomEvent("gymdrobe-cards-ready", {detail:start}));
  start();
  browser.document.closest = () => ({ origin: browser.location.origin, pathname: "/shop" });
  browser.document.dispatchEvent(new Event("click"));
  browser.location.pathname = "/shop";
  browser.location.search = "?search=private-query";
  now = 150;
  browser.dispatchEvent(new Event("gymdrobe-document-end"));
  append(100); // an old request finishing after a route change
  paint(240);
  resource({ getEntries: () => [
    {initiatorType:"img",duration:80,startTime:70}, // previous route
    {initiatorType:"img",duration:24,startTime:200,responseStatus:500},
    {initiatorType:"img",duration:96,startTime:201,name:"private-image.jpg"},
  ] });
  append(300);
  paint(1250);
  append(1300);
  paint(1500);
  assert.deepEqual(responses, [
    {page:"product",device:"desktop",metrics:{TTFB:80}},
    {page:"search",device:"desktop",metrics:{RoutePaint:140}},
    {page:"search",device:"desktop",metrics:{Image:96}},
    {page:"search",device:"desktop",metrics:{Batch:950}},
  ]);
  start();
  append(1500);
  active = false;
  browser.dispatchEvent(new Event("gymdrobe-speed-change"));
  active = true;
  paint(1600);
  append(1700);
  paint(1800);
  browser.dispatchEvent(new Event("pagehide"));
  assert.equal(responses.length,4);
});
