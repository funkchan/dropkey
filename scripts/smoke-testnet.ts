import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {Keypair,addr,claimArgs,createArgs,empty,expert,network,prepared,read,server,submit,u64} from "../integrations/chain.ts";

const deployment=JSON.parse(readFileSync("deployments/testnet.json","utf8"));
assert.equal(deployment.network,network);
const {vault,tokens:{XLM:asset}}=deployment;
assert.deepEqual(await read(vault,"assets"),Object.values(deployment.tokens));
const creator=Keypair.random(),recipient=Keypair.random(),link=Keypair.random();
for(const key of [creator,recipient])await server.requestAirdrop(key.publicKey());
async function invoke(key:Keypair,method:string,args:Parameters<typeof prepared>[3]){
  const tx=await prepared(key.publicKey(),vault,method,args);
  tx.sign(key);
  const r=await submit(tx);
  console.log(method,expert(r.hash));
  return r;
}
async function balance(a:string){
  const n=await read(asset,"balance",addr(a));
  assert(typeof n==="bigint");
  return n;
}
const initial=await balance(vault);
const who=recipient.publicKey();
const before=await balance(who);
const expires=BigInt(Math.floor(Date.now()/1000)+90)*1000n;
const amount=10000000n;
const {value:id}=await invoke(creator,"create",createArgs(creator.publicKey(),{occasion:0,asset,amount,slots:2,expires,note:"Dropkey smoke"},link));
assert(typeof id==="bigint");
assert.equal(await balance(vault),initial+2n*amount);
const claim=await invoke(recipient,"claim",claimArgs(vault,id,who,link));
assert.equal(claim.value,amount);
const receipt=await server.getTransaction(claim.hash);
assert(receipt.status==="SUCCESS");
const fee=BigInt(receipt.resultXdr.feeCharged.toString());
assert.equal(await balance(who),before+amount-fee);
assert.equal(await balance(vault),initial+amount);
assert.equal(await read(vault,"has_claimed",u64(id),addr(who)),true);
console.log("Waiting for expiry of drop",id);
while(BigInt(Date.now())<expires+12000n)await new Promise(r=>setTimeout(r,2000));
const refund=await invoke(creator,"clawback",[u64(id),empty]);
assert.equal(refund.value,amount);
assert.equal(await balance(vault),initial);
assert.deepEqual((await read(vault,"get",u64(id)) as {status:string[]}).status,["Returned"]);
console.log("Verified claim, fee-adjusted recipient balance and residual clawback.");
