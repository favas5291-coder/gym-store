import { test } from "node:test";
import assert from "node:assert/strict";
import { count, evidence, nextStep, stamp } from "../src/utils/salesReadiness.js";

test("MRP coverage is measured in variants, independent of proposed pricing and shoppable products", () => {
  const result = evidence({ verifiedVariants: 7, totalVariants: 1325, shoppable: 1,
    missingProducts: 89, missingVariants: 1318, priced: 90, draft: { verifiedVariants: 1325 } });
  assert.equal(result.title, "7 of 1,325 variants verified");
  assert.equal(result.missing, "1,318 variants awaiting MRP across 89 products");
  assert.equal(result.showBar, true);
});

test("unknown measurements are distinct from recorded zero and invalid ratios are hidden", () => {
  for (const value of [undefined, null, false, "0", -1, NaN, 2.5]) assert.equal(count(value), "Unknown");
  assert.equal(count(0), "0");
  assert.equal(evidence({verifiedVariants: 0, totalVariants: 0}).showBar, false);
  assert.equal(evidence({verifiedVariants: 8, totalVariants: 7}).showBar, false);
  assert.equal(evidence({}).missing, "Missing MRP count unknown");
  assert.equal(stamp(null), "Unknown");
  assert.equal(stamp("not recorded"), "Unknown");
  assert.match(stamp("2026-12-31T19:00:00.000Z"), /2027.*IST/);
});

test("an existing review or approval takes precedence over suggesting another upload", () => {
  const live = { missingVariants: 5, paused: 3 };
  assert.match(nextStep(live, "mrp-setup"), /SKU or variant ID/);
  assert.match(nextStep({...live,pageOutcomes:{conflict:1}}, "mrp-setup"), /conflicting MRPs/);
  assert.match(nextStep(live, "mrp-setup", { reviewReply: true }), /supplier reply/);
  assert.match(nextStep(live, "publish"), /confirm publication/);
  assert.match(nextStep(live, "activate"), /review and save/i);
  assert.equal(nextStep({paused: 0, missingVariants: 0}, "store"), null);
});

test("completed page checks and incomplete probes require different next steps", () => {
  const missing = { missing:90, evidence:0, failed:0, conflict:0, unrecorded:0 };
  const advise = (changes = {}) => nextStep({missingVariants:1318, pageOutcomes:{...missing,...changes}}, "mrp-setup");
  assert.match(advise(), /one official India price list/);
  assert.match(advise({failed:1}), /retry/);
  assert.match(advise({unrecorded:1}), /unknown/);
  assert.match(advise({conflict:1,failed:1}), /conflicting MRPs/);
  for (const changes of [{missing:0}, {failed:undefined}, {evidence:1}])
    assert.doesNotMatch(advise(changes), /no explicit MRP/);
});
