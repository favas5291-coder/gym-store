import test from "node:test";
import assert from "node:assert/strict";
import { connectionChanges, connectionView, verificationView, savedConnectionCheck } from "../src/utils/importVerification.js";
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

test("a saved feed is a configuration, not evidence of a readable catalogue", () => {
  const brand = { ...source, origin:"https://brand.example", feed:"https://brand.example/", platform:"feed" };
  for (const issue of ["homepage","credentials","policy-unknown","needs-access","unreachable"]) {
    const view = verificationView({...detail,source:brand,verification:{stage:"catalogue",issue}});
    assert.equal(view.checked,false);
    assert.equal(view.stage,"Catalogue access");
    assert.ok(view.problem?.[1]);
  }
  const evidence = verificationView({...detail,source:brand,total:12,verification:{stage:"verification",issue:"needs-access"}});
  assert.equal(evidence.checked,true);
  assert.equal(evidence.problem[2],"prices");
  const expired = verificationView({...detail,source:{...brand,mrpAutomation:{expired:true}}});
  assert.equal(expired.canVerify,true);
});

test("connection test reveals only known labels and safe field names", () => {
  const source = {feed:"https://brand.example/?token=secret",origin:"https://brand.example?code=secret"};
  const failed = connectionView(source,{valid:false,stage:"catalogue",type:"feed",issue:"policy-unknown",
    fields:["secret=123", "sku"]});
  assert.equal(failed.origin,"https://brand.example");
  assert.equal(failed.type,"Feed");
  assert.equal(failed.problem[0],"Access policy unavailable");
  assert.deepEqual(failed.fields,[]);
  const check = connectionView(source,{valid:true,stage:"complete",type:"feed",
    fields:["sku","sku","name","authorization","https://brand.example?secret", {sku:"not a label"}]});
  assert.deepEqual(check.fields,["sku","name"]);
  assert.equal(check.valid,true);
  assert.doesNotMatch(JSON.stringify([failed,check]),/secret|authorization/);
  assert.equal(connectionView(source,{valid:true,issue:"homepage"}).valid,false);
});

test("saved diagnostics never mask a new incident, changed source, or independent MRP issue", () => {
  const check = {revision:2,checkedAt:"2026-08-02T01:00:00Z",valid:true};
  const current = {...source,connectionCheck:check};
  assert.equal(savedConnectionCheck(current, {createdAt:"2026-08-01T01:00:00Z"}), check);
  assert.equal(savedConnectionCheck(current, {updatedAt:"2026-08-03T01:00:00Z"}), null);
  assert.equal(savedConnectionCheck(current, {active:true}), null);
  assert.equal(savedConnectionCheck({...current,revision:3}), null);
  const view = verificationView({...detail, source:current, verification:{stage:"verification",issue:"mrp-source"}});
  assert.equal(view.stage,"Price verification");
  assert.equal(view.problem[2],"prices");
});
