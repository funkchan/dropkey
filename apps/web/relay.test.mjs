import {test} from "node:test";
import assert from "node:assert/strict";
import {rejectRequest,allowedInvocation} from "./lib/relay-policy.ts";

test("Channels accepts only same-origin, bounded JSON",()=>{
  const origin="https://dropkey.test";
  const make=(o=origin,length="512",type="application/json")=>new Request(origin+"/api/channels",{
    method:"POST",headers:{origin:o,"content-type":type,"content-length":length}
  });
  assert.equal(rejectRequest(make()),null);
  assert.equal(rejectRequest(make("https://dropkey.test.invalid")),403);
  assert.equal(rejectRequest(make(origin,"512","application/jsonp")),403);
  for(const size of ["0","-1","32769","NaN"])assert.equal(rejectRequest(make(origin,size)),413);
});
test("sponsorship is scoped by target, method and arity",()=>{
  const allowed=(...args)=>allowedInvocation("vault",["asset"],...args);
  assert(allowed("vault","claim",4));
  assert(allowed("vault","create",2));
  assert(allowed("asset","transfer",3));
  assert(!allowed("other","claim",4));
  assert(!allowed("vault","claim",3));
  assert(allowed("vault","clawback",2));
  assert(!allowed("other","clawback",2));
  assert(!allowed("asset","approve",4));
  assert(!allowed("other","transfer",3));
});
