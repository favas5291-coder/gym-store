import test from "node:test";
import assert from "node:assert/strict";
import {searchPhotoCandidate as hint} from "../src/utils/publicProductRoute.js";

test("search hints require a narrow set of distinct active titles, a single unfiltered query and suitable network",()=>{
  const row={name:"Gym Training Tee"};
  const query="?search=TRAINING";
  assert.equal(hint([null,{...row,isActive:false},row],query),row);
  const other = {name:"Training Gloves"};
  assert.equal(hint([row,other],query),row);
  assert.equal(hint([row,other,{name:"Training Shoes"}],query),undefined);
  assert.equal(hint([row,row],query),undefined);
  for (const q of ["?search=x","?search=shoes",query+"&page=2",query+"&category=cap",query+"&search=socks"])
    assert.equal(hint([row],q),undefined);
  for (const quality of [{saveData:true},{effectiveType:"slow-2g"},{effectiveType:"2g"}])
    assert.equal(hint([row],query,quality),undefined);
  assert.equal(hint([row,...Array(1000)],query),undefined);
});
