import { test } from "node:test";
import assert from "node:assert/strict";
import { indiaDate, rangeError, activityQuery, oldestReadyJob, workerStatus, jobView } from "../src/utils/marketplaceActivity.js";

test("marketplace periods use inclusive Indian dates and never include stale custom dates", () => {
  assert.equal(indiaDate(Date.parse("2026-04-03T18:29:59Z")), "2026-04-03");
  assert.equal(indiaDate(Date.parse("2026-04-03T18:30:00Z")), "2026-04-04");
  const f = {brand:"sample", period:"custom", from:"2024-01-01", to:"2024-12-31", active:true};
  assert.equal(rangeError(f, "2026-01-01"), "");
  for (const override of [{from:""}, {from:"2024-02-30"}, {to:"2025-01-01"},
    {to:"2026-12-31"}, {to:"2023-01-01"}])
    assert.ok(rangeError({...f,...override},"2026-01-01"));
  assert.equal(activityQuery(f),"period=custom&brand=sample&active=1&from=2024-01-01&to=2024-12-31");
  assert.equal(activityQuery({...f, period:"today", brand:"", active:false}), "period=today");
});

test("a worker cannot appear active with a missing or expired signal", () => {
  const asOf = "2026-01-02T13:00:00Z";
  for (const heartbeat of [null, "yesterday", "2026-01-02T12:58:29Z"])
    assert.equal(workerStatus({status:"Active", heartbeat}, asOf), "No recent signal");
  assert.equal(workerStatus({status:"Off", heartbeat:null}, asOf), "Off");
  assert.equal(workerStatus({status:"Delayed", heartbeat:asOf}, asOf), "Delayed");
});

test("marketplace scan progress never equates inspected rows to products for sale", () => {
  const job = { active:true, state:"running", inspected:10, expected:30, speed:200 };
  assert.equal(jobView(job).percent, 33);
  assert.equal(jobView(job).speed, "200 products/min");
  for (const change of [{expected:null},{inspected:30},{state:"partial"},{active:false}])
    assert.equal(jobView({...job, ...change}).percent, null);
  assert.equal(jobView({...job, inspected:30, active:false, state:"completed"}).percent,100);
});

test("product filter values are encoded and future retries do not count as overdue", () => {
  const query = activityQuery({ period: "today", search: " 0001&2 ", method: "page", job: "aa", restriction: "mrp" });
  assert.equal(query, "period=today&search=0001%262&method=page&restriction=mrp&job=aa");
  const now = "2026-04-03T18:30:00Z";
  const jobs = [{ name: "Later", queuedAt: "2026-04-03T18:31:00Z" }, { name: "Current", queuedAt: null }];
  assert.equal(oldestReadyJob(jobs, now), null);
  jobs.push({ name: "Oldest", queuedAt: "2026-04-03T18:28:00Z" }, { name: "Second", queuedAt: now });
  assert.equal(oldestReadyJob(jobs, now).name, "Oldest");
  assert.equal(oldestReadyJob(jobs, now).seconds, 120);
});
