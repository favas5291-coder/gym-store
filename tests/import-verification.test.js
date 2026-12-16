import test from "node:test";
import assert from "node:assert/strict";
import { connectionChanges, verificationView } from "../src/utils/importVerification.js";
import { updateProgress } from "../src/utils/scanProgress.js";

const source = { id:"brand", revision:2, platform:"" };
const detail = { source, total:0, jobs:[], verification:{ stage:"detection", pending:false, retryable:0 } };

test("saved IDs are not verified connections and a first empty scan differs from an unchecked brand", () => {
  const unchecked = verificationView(detail);
  assert.equal(unchecked.checked, false);
  assert.equal(unchecked.canVerify, true);
  assert.equal(unchecked.canRetry, false);
  for (const [issue,title] of Object.entries({
    "no-catalogue":"No catalogue detected", "needs-access":"Needs access", empty:"No products found",
    partial:"Scan incomplete", "missing-mrp":"Missing official MRP", unreachable:"Source temporarily unreachable",
    changed:"Settings changed",
  })) {
    const state = verificationView({...detail,verification:{issue}});
    assert.equal(state.checked, issue === "empty");
    assert.equal(state.problem[0],title);
  }
  assert.equal(verificationView({...detail,verification:{lastGood:{products:3},issue:"partial"}}).checked,true);
});

test("join work on the current revision and allow targeted retries only when idle", () => {
  const busy = { ...detail, jobs:[{active:true, mode:"import"}], verification:{retryable:2} };
  assert.equal(verificationView(busy).join, true);
  assert.equal(verificationView(busy).canVerify, true);
  assert.equal(verificationView(busy).canRetry, false);
  assert.equal(verificationView({...busy,jobs:[]}).canRetry,true);
  for (const state of [
    {...busy,jobs:[{active:true,mode:"activate"}]},
    {...busy,jobs:[],source:{...source,paused:true}},
    {...busy,jobs:[],source:{...source,revision:undefined}},
    {...busy,jobs:[],verification:{retryable:3,pending:true}},
  ]) {
    assert.equal(verificationView(state).canRetry,false);
    assert.equal(verificationView(state).canVerify,false);
  }
});

test("only an explicit feed edit gets sent, including a deliberate clear", () => {
  const prior = { ...source, platform:"shopify",feed:"", categoryMap:{"tee":"T-Shirt"} };
  assert.deepEqual(connectionChanges(prior,{...prior,interval:5}),{revision:2,interval:5});
  assert.deepEqual(connectionChanges(source,{...source,feed:"",credential:"",webhookKey:""}),{revision:2});
  const feed = "https://shop.example/catalogue";
  assert.deepEqual(connectionChanges(prior,{...prior,feed}),{revision:2,feed});
  assert.deepEqual(connectionChanges({...prior,feed},prior),{revision:2,feed:""});
});

test("a queued follow-up forces a fresh settings read and cosmetic polling does not discard history", () => {
  const job = {_id:"job",active:true,mode:"prepare"};
  const prior = {...detail,jobs:[job,{_id:"older"}],verification:{pending:true,stage:"detection"}};
  const response = { success:true, revision:2, scan:{ id:"job", state:"running", active:true },
    job:{...job,methodA:4},verification:{pending:true,stage:"import"} };
  const next = updateProgress(prior,response);
  assert.equal(next.verification.stage,"import");
  assert.equal(next.jobs[0].methodA,4);
  assert.equal(next.jobs[1]._id,"older");
  assert.equal(updateProgress(prior,{...response,verification:{pending:false}}),null);
  assert.equal(updateProgress(prior,{...response,revision:3}),null);
});
