import {test} from "node:test";
import assert from "node:assert/strict";
import {Account,Asset,Operation,SorobanDataBuilder,TransactionBuilder} from "@stellar/stellar-sdk";
import {Keypair,claimArgs,network} from "./chain.ts";
import {walletClaim} from "./wallet-claim.ts";

const vault="CB6PJ34IN72YDGLVFJQ2ZRUCYSDTJKNLC7B7ZAN54KUVYFMYPZGH2RIS",other="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const taker=Keypair.random(),me=taker.publicKey(),link=Keypair.random();
type Options={target?:string;method?:string;to?:string;twice?:boolean;source?:string;signed?:boolean;plain?:boolean};
function build({target=vault,method="claim",to=me,twice,source,signed=true,plain}:Options={}){
  const call=Operation.invokeContractFunction({contract:target,function:method,args:claimArgs(vault,5n,to,link),source});
  const builder=new TransactionBuilder(new Account(me,"1"),{fee:"100",networkPassphrase:network}).addOperation(call).setTimeout(0);
  if(twice)builder.addOperation(call);
  if(!plain)builder.setSorobanData(new SorobanDataBuilder().setResourceFee(12345).build());
  const tx=builder.build();
  if(signed)tx.sign(taker);
  return tx;
}

test("a signed claim that pays its signer is sponsored",()=>{
  const {tx,resourceFee}=walletClaim(build().toXdr(),vault);
  assert.equal(tx.source,me);
  assert.equal(resourceFee,12345n);
});
test("anything else from a wallet is refused",()=>{
  const cases:[Options,RegExp][]=[
    [{signed:false},/not signed/],[{target:other},/Only claims/],[{method:"clawback"},/Only claims/],[{method:"create"},/Only claims/],
    [{to:Keypair.random().publicKey()},/pays someone else/],[{source:Keypair.random().publicKey()},/single claim/],[{plain:true},/not prepared/]
  ];
  for(const [options,reason] of cases)assert.throws(()=>walletClaim(build(options).toXdr(),vault),reason);
  for(const body of [undefined,7,"","AAAA"])assert.throws(()=>walletClaim(body,vault));
});
test("payments and fee bumps are refused",()=>{
  const payment=new TransactionBuilder(new Account(me,"1"),{fee:"100",networkPassphrase:network})
    .addOperation(Operation.payment({destination:link.publicKey(),asset:Asset.native(),amount:"1"})).setTimeout(0).build();
  payment.sign(taker);
  assert.throws(()=>walletClaim(payment.toXdr(),vault),/single claim/);
  const bump=TransactionBuilder.buildFeeBumpTransaction(taker,"100000",build(),network);
  bump.sign(taker);
  assert.throws(()=>walletClaim(bump.toXdr(),vault),/Fee bumps/);
});
