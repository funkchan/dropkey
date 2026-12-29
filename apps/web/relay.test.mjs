import {test} from "node:test";
import assert from "node:assert/strict";
import {rejectRequest,allowedInvocation,addressCredential} from "./lib/relay-policy.ts";
import {admit,localLimiter} from "./lib/relay-limit.ts";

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
test("relay limits hold per visitor, in total and over a sliding minute",()=>{
  let hits=[];
  const ask=(visitor,now)=>{const next=admit(hits,visitor,now);if(next)hits=next;return !!next;};
  for(let i=0;i<30;i++)assert(ask("busy",i));
  assert(!ask("busy",40));
  for(let i=0;i<30;i++)assert(ask("other",50));
  assert(!ask("new",60));
  assert.equal(hits.length,60);
  assert(!ask("busy",59999));
  assert(ask("busy",60000));
  assert(!ask("busy",60000));
  const local=localLimiter();
  for(let i=0;i<60;i++)assert(local.allow("local"));
  assert(!local.allow("local"));
});
