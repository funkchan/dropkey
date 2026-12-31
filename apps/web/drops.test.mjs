import {test} from "node:test";
import assert from "node:assert/strict";
import {short,timeLeft} from "./lib/format.ts";
import {assign,hasNote,together,statusOf,summarize} from "./lib/drops.ts";
import {addressProblem} from "./payouts.ts";

const minute=60000,hour=60*minute,day=24*hour;
test("countdown shows its two largest units",()=>{
  assert.equal(timeLeft(6*day+14*hour+5*minute),"6d 14h left");
  assert.equal(timeLeft(7*day),"7d left");
  assert.equal(timeLeft(14*hour+5*minute),"14h 5m left");
  assert.equal(timeLeft(12*minute),"12m left");
  assert.equal(timeLeft(30000),"Under 1m left");
  assert.equal(timeLeft(0),"Expired");
});

const drop=(status,slots,remaining,expires,asset="XLM")=>({id:1n,creator:"G",remaining,units:BigInt(remaining)*10n,status:[status],
  terms:{occasion:0,asset,per_slot:10n,slots,expires_ms:BigInt(expires)}});
test("dashboard totals separate assets and leave returned drops out of progress",()=>{
  const drops=[drop("Open",4,3,200),drop("Open",2,2,50),drop("Filled",1,0,50,"USDC"),drop("Returned",5,0,50)];
  assert.deepEqual(drops.map(d=>statusOf(d,100)),["Open","Expired","Claimed","Returned"]);
  const total=summarize(drops,100);
  assert.deepEqual([...total.funded],[["XLM",110n],["USDC",10n]]);
  assert.deepEqual([...total.claimed],[["XLM",10n],["USDC",10n]]);
  assert.deepEqual([...total.unclaimed],[["XLM",50n]]);
  assert.deepEqual([...total.ready],[["XLM",20n]]);
  assert.equal(total.percent,28);
  assert.equal(total.returned,1);
  assert.equal(summarize([],100).percent,0);
});

test("a destination is checked before anything is signed",()=>{
  const good="GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
  assert.equal(short(good),"GAAZ…CWN7");
  assert.equal(addressProblem(good),undefined);
  assert.match(addressProblem(good.slice(0,-1)+"8"),/not a valid Stellar address/);
  assert.match(addressProblem("S"+"A".repeat(55)),/secret key/);
});

test("a payout's drops are found together and matched to a pasted list",()=>{
  const digest=n=>new Uint8Array(32).fill(n);
  const payout=(id,per_slot,slots,more={})=>({id,status:["Open"],remaining:slots,units:per_slot*BigInt(slots),
    terms:{occasion:1,asset:"XLM",per_slot,slots,expires_ms:5000n,metadata_hash:digest(1),...more}});
  const a=payout(1n,30n,2),b=payout(2n,45n,1);
  const others=[payout(3n,30n,1,{expires_ms:6000n}),payout(4n,30n,1,{metadata_hash:digest(2)}),payout(5n,30n,1,{asset:"USDC"}),payout(6n,30n,1,{occasion:0}),
    {...payout(7n,30n,1),status:["Filled"]}];
  assert.deepEqual(together([a,...others,b],a,1000).map(d=>d.id),[1n,2n]);
  assert.deepEqual(together([a,...others,b],others[3],1000).map(d=>d.id),[6n]);
  const rows=[{to:"x",amount:30n},{to:"y",amount:45n},{to:"z",amount:30n}];
  assert.deepEqual(assign([a,b],rows),[["x","z"],["y"]]);
  assert.equal(assign([a,b],rows.slice(1)),undefined);
  assert.equal(assign([a,b],[...rows,{to:"w",amount:1n}]),undefined);
});
test("a drop knows whether it had a note",async()=>{
  const drop=async note=>({terms:{metadata_hash:new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(note)))}});
  assert.equal(hasNote(await drop("")),false);
  assert.equal(hasNote(await drop("Lunch")),true);
});
