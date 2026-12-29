import {test} from "node:test";
import assert from "node:assert/strict";
import {Keypair,claimsOf,i128,patient,prepared,read,retryAfter,server,u32,u64,xdr} from "./chain.ts";
import {isNotice} from "../apps/web/lib/failure.ts";

const vault="CB6PJ34IN72YDGLVFJQ2ZRUCYSDTJKNLC7B7ZAN54KUVYFMYPZGH2RIS";
const http=(status:number,wait?:string)=>Object.assign(Error("Request failed"),{response:{status,headers:new Headers(wait?{"retry-after":wait}:{})}});

test("a read is repeated while the RPC server is busy, and only then",async t=>{
  let calls=0,failure:unknown={code:-32004,message:"any text"};
  t.mock.method(server,"simulateTransaction",async()=>{
    if(++calls<2)throw failure;
    return {result:{auth:[],retval:xdr.ScVal.scvU32(7)},transactionData:{},latestLedger:1};
  });
  for(failure of [failure,http(429),http(502),http(503),http(504)]){calls=0;assert.equal(await read(vault,"count",u32(0)),7);assert.equal(calls,2);}
  // The words do not matter, only the code does.
  for(failure of [{code:-32602,message:"preflight queue full; retry later"},Error("too many requests"),http(400),http(500)]){
    calls=0;
    await assert.rejects(read(vault,"count",u32(0)),e=>e===failure);
    assert.equal(calls,1);
  }
});
test("Retry-After is followed, up to ten seconds",async t=>{
  const now=Date.parse("Tue, 29 Dec 2026 12:00:00 GMT");
  assert.equal(retryAfter(http(429,"3"),now),3000);
  assert.equal(retryAfter(http(429,"Tue, 29 Dec 2026 12:00:04 GMT"),now),4000);
  assert.equal(retryAfter({response:{status:429,headers:{"retry-after":"2"}}},now),2000);
  assert.equal(retryAfter(http(429,"3600"),now),10000);
  assert.equal(retryAfter(http(429,"Tue, 29 Dec 2026 11:00:00 GMT"),now),0);
  for(const e of [http(429),http(429,"soon"),{code:-32004},undefined])assert.equal(retryAfter(e,now),undefined);
  const waits:number[]=[];
  t.mock.method(globalThis,"setTimeout",(done:()=>void,ms:number)=>{waits.push(ms);queueMicrotask(done);});
  let calls=0;
  assert.equal(await patient(async()=>{if(++calls<2)throw http(429,"7");return "ok";}),"ok");
  assert.deepEqual(waits,[7000]);
  waits.length=0;
  await assert.rejects(patient(async()=>{throw http(503);}),e=>isNotice(e)&&/busy/.test(e.message));
  assert.equal(waits.length,4,"it gives up after a few tries");
});
test("a busy server is not mistaken for an empty wallet",async t=>{
  const who=Keypair.random().publicKey();
  let answer:()=>unknown=()=>({entries:[]});
  t.mock.method(server,"getLedgerEntries",async()=>answer());
  await assert.rejects(prepared(who,vault,"claim",[]),{code:"unfunded"});
  t.mock.method(globalThis,"setTimeout",(done:()=>void)=>{queueMicrotask(done);});
  answer=()=>{throw {code:-32004};};
  await assert.rejects(prepared(who,vault,"claim",[]),{code:"busy"});
});
test("recent claims cover every page, newest first",async t=>{
  const who=Keypair.random().publicKey(),asked:Record<string,unknown>[]=[],total=2005;
  const event=(n:number)=>({txHash:String(n),topic:[xdr.ScVal.scvSymbol("DropClaimed"),u64(BigInt(n))],
    value:xdr.ScVal.scvMap([new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol("asset"),val:xdr.ScVal.scvSymbol("XLM")}),new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol("paid"),val:i128(5n)})])});
  t.mock.method(server,"getLatestLedger",async()=>({sequence:50000}));
  t.mock.method(server,"getEvents",async(request:{cursor?:string;limit:number})=>{
    asked.push(request);
    const from=Number(request.cursor??0),events=Array.from({length:Math.min(request.limit,total-from)},(_,i)=>event(from+i+1));
    return {events,cursor:String(from+events.length)};
  });
  const claims=await claimsOf(vault,who);
  assert.equal(claims.length,total);
  assert.deepEqual([claims[0].id,claims[0].paid,claims.at(-1)!.id],[BigInt(total),5n,1n]);
  assert.deepEqual(asked.map(r=>[r.startLedger,r.cursor]),[[40010,undefined],[undefined,"1000"],[undefined,"2000"]]);
});
