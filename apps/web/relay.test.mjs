import {test} from "node:test";
import assert from "node:assert/strict";
import {rejectRequest,allowedInvocation,addressCredential} from "./lib/relay-policy.ts";
import {localLimits,withinLimits} from "./lib/relay-limit.ts";

test("Channels accepts only same-origin, bounded JSON",()=>{
  const origin="https://dropkey.test";
  const make=(o=origin,length="512",type="application/json")=>new Request(origin+"/api/channels",{
    method:"POST",headers:{origin:o,"content-type":type,"content-length":length}
  });
  assert.equal(rejectRequest(make(),origin),null);
  assert.equal(rejectRequest(make(),"https://other.test"),403);
  assert.equal(rejectRequest(make("https://dropkey.test.invalid"),origin),403);
  assert.equal(rejectRequest(make(origin,"512","application/jsonp"),origin),403);
  for(const size of ["0","-1","32769","NaN"])assert.equal(rejectRequest(make(origin,size),origin),413);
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
test("sponsorship accepts signed address credentials only",()=>{
  for(const type of ["sorobanCredentialsAddress","sorobanCredentialsAddressV2"])assert(addressCredential({type}));
  for(const type of ["sorobanCredentialsSourceAccount","sorobanCredentialsAddressWithDelegates"])assert(!addressCredential({type}));
});
test("one visitor cannot spend the shared allowance",async()=>{
  const used=[];
  const limits={RELAY_VISITOR:{limit:async({key})=>({success:key!=="busy"})},RELAY_TOTAL:{limit:async({key})=>{used.push(key);return {success:used.length<=1};}}};
  assert.equal(await withinLimits(limits,"busy"),false);
  assert.deepEqual(used,[]);
  assert.equal(await withinLimits(limits,"new"),true);
  assert.equal(await withinLimits(limits,"new"),false);
  const local=localLimits();
  for(let i=0;i<60;i++)assert(await withinLimits(local,"local"));
  assert.equal(await withinLimits(local,"local"),false);
});
