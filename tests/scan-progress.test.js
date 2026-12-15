import { test } from "node:test";
import assert from "node:assert/strict";
import { duration, scanView, updateProgress } from "../src/utils/scanProgress.js";

const scan = { id:"a", active:true, state:"running", inspectedProducts:10, expectedProducts:90,
  elapsedMs:20000, productsPerMinute:30, etaSeconds:160 };

test("measured throughput and ETA relate to processing only", () => {
  const v = scanView(scan);
  assert.equal(v.percent,11);
  assert.equal(v.speed,"30 products/min");
  assert.equal(v.eta,"2m 40s");
  assert.equal(v.elapsed,"20s");
  for (const bad of [null,-1,"2",Infinity]) assert.equal(duration(bad),null);
  assert.equal(duration(400),"<1s");
  assert.equal(duration(3661000),"1h 1m");
  assert.equal(scanView({...scan, expectedProducts:null}).eta,null);
  assert.equal(scanView({...scan, inspectedProducts:null}).percent,null);
  assert.equal(scanView({...scan, state:"retrying"}).eta,null);
  assert.equal(scanView({...scan, productsPerMinute:0}).speed,null);
});

test("a complete job and verified MRP coverage are independent", () => {
  const end = {...scan, inspectedProducts:90, verifiedVariants:7, inspectedVariants:1325};
  for (const state of ["running","failed","interrupted","partial","unchanged","retrying","idle","paused"]) {
    const v = scanView({...end, state});
    assert.equal(v.percent,null);
    assert.equal(v.complete,false);
    assert.equal(v.eta,null);
  }
  const finished = {...end, active:false, state:"completed", complete:true};
  assert.equal(scanView(finished).percent,100);
  assert.equal(scanView({...finished, complete:false}).percent,null);
  assert.equal(scanView(scan,{checked:86, expected:321}).percent,26);
  assert.equal(scanView(scan,{checked:321, expected:321}).percent,null);
});

test("status poll never commits a different job, settings revision or terminal transition", () => {
  const oldJob = { _id:"a", active:true, discovered:3 };
  const detail = {source:{revision:2}, jobs:[oldJob, {_id:"prev"}]};
  const job = {...oldJob, discovered:12};
  const data = {success:true,revision:2,scan,job};
  const merged = updateProgress(detail,data);
  assert.equal(merged.jobs[0].discovered,12);
  assert.equal(detail.jobs[0].discovered,3);
  assert.equal(merged.jobs[1]._id,"prev");
  assert.equal(merged.scan,scan);
  for (const change of [{revision:3},{job:{...job,_id:"b"}},{scan:{...scan,id:"b"}},
      {job:{...job,active:false},scan:{...scan,active:false}},{success:false},{job:null}])
    assert.equal(updateProgress(detail,{...data,...change}),null);
});
