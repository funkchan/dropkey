import {test} from "node:test";
import assert from "node:assert/strict";
import {Refusal,logged,rejectRequest,allowedInvocation,addressCredential} from "./lib/relay-policy.ts";
import {admit,dailyFees,issue,localLimiter,newChallenge,redeem,reserve} from "./lib/relay-limit.ts";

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
test("logs name a fixed reason and never quote the request",()=>{
  assert.equal(logged(new Refusal("call not allowed")),"call not allowed");
  let quoted;
  try{JSON.parse('{"xdr":secret}');}catch(e){quoted=e;}
  for(const e of [quoted,Error("Bad value SECRET"),"SECRET",{message:"SECRET"},undefined])assert.equal(logged(e),"upstream error");
});
test("a sign-in challenge works once, for two minutes",()=>{
  const [a,b]=[newChallenge(),newChallenge()];
  assert.notEqual(a,b);
  assert.match(a,/^[\w-]{43}$/);
  let open=issue(issue({},a,0),b,1000);
  const first=redeem(open,a,5000);
  assert(first.valid);
  assert(!redeem(first.open,a,5001).valid,"used");
  assert(!redeem(first.open,b,121000).valid,"too old");
  assert(redeem(first.open,b,120999).valid);
  for(const text of ["","__proto__","constructor","toString"])assert(!redeem(open,text,5000).valid);
  assert.deepEqual(Object.keys(issue(open,"c",200000)),["c"],"old ones are forgotten");
});
test("wallet claims share a daily budget, and none is sent twice",()=>{
  const noon=Date.parse("2026-12-29T12:00:00Z");
  let {book,answer}=reserve(undefined,"a",60,noon,100);
  assert.equal(answer,"ok");
  assert.equal(reserve(book,"a",1,noon+1,100).answer,"repeated");
  assert.equal(reserve(book,"b",41,noon+1,100).answer,"spent");
  ({book,answer}=reserve(book,"b",40,noon+1,100));
  assert.equal(answer,"ok");
  assert.equal(reserve(book,"c",1,noon+2,100).answer,"spent");
  assert.equal(reserve(book,"c",1,noon+43200000,100).answer,"ok","a new day starts a new budget");
  assert.equal(dailyFees,100_000_000);
});
