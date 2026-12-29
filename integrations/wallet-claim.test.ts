import {test} from "node:test";
import assert from "node:assert/strict";
import {Account,Asset,Networks,Operation,SorobanDataBuilder,TransactionBuilder} from "@stellar/stellar-sdk";
import {ChannelsClient} from "@openzeppelin/relayer-plugin-channels/dist/client/index.js";
import type {Config} from "../apps/web/lib/api.ts";
import {Keypair,claimArgs,network,server,xdr} from "./chain.ts";
import {maxFee,sponsorClaim,walletClaim,type Booking} from "./wallet-claim.ts";

const vault="CB6PJ34IN72YDGLVFJQ2ZRUCYSDTJKNLC7B7ZAN54KUVYFMYPZGH2RIS",other="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const taker=Keypair.random(),me=taker.publicKey(),link=Keypair.random();
type Options={target?:string;method?:string;to?:string;twice?:boolean;source?:string;signers?:Keypair[];plain?:boolean;ends?:number;fee?:string;resource?:number;on?:string};
function build({target=vault,method="claim",to=me,twice,source,signers=[taker],plain,ends=50,fee="100",resource=12345,on=network}:Options={}){
  const call=Operation.invokeContractFunction({contract:target,function:method,args:claimArgs(vault,5n,to,link),source});
  const builder=new TransactionBuilder(new Account(me,"1"),{fee,networkPassphrase:on}).addOperation(call).setTimebounds(0,ends&&Math.floor(Date.now()/1000)+ends);
  if(twice)builder.addOperation(call);
  if(!plain)builder.setSorobanData(new SorobanDataBuilder().setResourceFee(resource).build());
  const tx=builder.build();
  tx.sign(...signers);
  return tx;
}

test("a signed claim that pays its signer is accepted",()=>{
  const {tx,account,hash}=walletClaim(build().toXdr(),vault);
  assert.equal(tx.source,me);
  assert.equal(account,me);
  assert.match(hash,/^[0-9a-f]{64}$/);
});
test("anything else from a wallet is refused, with a fixed reason",()=>{
  const cases:[Options,string][]=[
    [{signers:[]},"not signed by the claimant"],[{signers:[link]},"not signed by the claimant"],[{signers:[taker,link]},"not signed by the claimant"],
    [{on:Networks.PUBLIC},"not signed by the claimant"],[{target:other},"call not allowed"],[{method:"clawback"},"call not allowed"],[{method:"create"},"call not allowed"],
    [{to:Keypair.random().publicKey()},"pays someone else"],[{source:Keypair.random().publicKey()},"not a single claim"],[{twice:true},"not a single claim"],
    [{plain:true},"not prepared"],[{ends:0},"open too long"],[{ends:90},"open too long"],[{ends:-5},"expired"],
    [{fee:String(maxFee+1n)},"fee too high"],[{resource:Number(maxFee)+1},"fee too high"]
  ];
  for(const [options,message] of cases)assert.throws(()=>walletClaim(build(options).toXdr(),vault),{name:"Refusal",message});
  for(const body of [undefined,7,"","AAAA"])assert.throws(()=>walletClaim(body,vault),{message:"malformed request"});
  assert.throws(()=>walletClaim(build().toXdr(),""),{message:"call not allowed"});
});
test("payments and fee bumps are refused",()=>{
  const payment=new TransactionBuilder(new Account(me,"1"),{fee:"100",networkPassphrase:network})
    .addOperation(Operation.payment({destination:link.publicKey(),asset:Asset.native(),amount:"1"})).setTimeout(50).build();
  payment.sign(taker);
  assert.throws(()=>walletClaim(payment.toXdr(),vault),{message:"not a single claim"});
  const bump=TransactionBuilder.buildFeeBumpTransaction(taker,"100000",build(),network);
  bump.sign(taker);
  assert.throws(()=>walletClaim(bump.toXdr(),vault),{message:"not a single claim"});
});
test("a claim is limited, simulated and booked, in that order, before it is sent",async t=>{
  const steps:string[]=[];
  let works=true,cheapest="12345",admitted=true,booking:Booking="ok";
  t.mock.method(server,"simulateTransaction",async()=>{steps.push("simulate");
    return works?{result:{auth:[],retval:xdr.ScVal.scvVoid()},transactionData:{},minResourceFee:cheapest,latestLedger:1}:{error:"Error(Contract, #3)",latestLedger:1};});
  t.mock.method(ChannelsClient.prototype,"submitTransaction",async()=>{steps.push("send");return {hash:"a".repeat(64)};});
  const run=()=>{steps.length=0;return sponsorClaim(build().toXdr(),{vault} as Config,"key",{
    admit(account){assert.equal(account,me);steps.push("admit");return admitted;},
    reserve(hash,fee){assert.match(hash,/^[0-9a-f]{64}$/);assert(fee>=12345);steps.push("book");return booking;}});};
  assert.deepEqual(await run(),{hash:"a".repeat(64)});
  assert.deepEqual(steps,["admit","simulate","book","send"]);
  for(booking of ["repeated","spent"] as const){assert.equal(await run(),booking);assert(!steps.includes("send"));}
  cheapest="100";await assert.rejects(run(),{message:"fee too high"});assert(!steps.includes("book"));
  works=false;await assert.rejects(run(),{message:"would fail"});assert(!steps.includes("book"));
  admitted=false;assert.equal(await run(),"busy");assert.deepEqual(steps,["admit"]);
});
