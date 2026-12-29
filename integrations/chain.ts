import { Account, Address, BASE_FEE, Contract, Keypair, Networks, StrKey, TransactionBuilder,
  hash, nativeToScVal as val, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import type { Draft, DropState } from "../apps/web/lib/api.ts";

export { Address, Keypair, hash, Networks, TransactionBuilder, rpc, scValToNative, xdr };
export const url="https://soroban-testnet.stellar.org";
export const server=new rpc.Server(url);
export const network=Networks.TESTNET;
export const addr=(s:string)=>new Address(s).toScVal();
export const u64=(n:bigint)=>val(n,{type:"u64"});
export const u32=(n:number)=>val(n,{type:"u32"});
export const i128=(n:bigint)=>val(n,{type:"i128"});
export const empty=xdr.ScVal.scvVoid();
export const expert=(h:string)=>"https://stellar.expert/explorer/testnet/tx/"+h;
const bytes=(v:Uint8Array)=>xdr.ScVal.scvBytes(Buffer.from(v));
const symbol=(s:string)=>xdr.ScVal.scvSymbol(s);
const digest=(s:string)=>bytes(hash(Buffer.from(s,"utf8")));
export const matches=(note:string,digest:Uint8Array)=>hash(Buffer.from(note,"utf8")).every((b:number,i:number)=>b===digest[i]);

// Contract codes come from the vault for claim and clawback, and from the asset contract for transfers.
const reasons:Record<string,string>={
  "create:10":"This wallet does not have enough of that asset to fund the drop. Add some, or enter a smaller amount.",
  "create:13":"This wallet does not hold that asset yet. Add the asset in your wallet, then try again.",
  "claim:3":"Someone else claimed the last of this drop. Ask the sender for a new link.",
  "claim:4":"This drop has expired. Ask the sender for a new link.",
  "claim:5":"You already claimed this drop.",
  "claim:13":"Your wallet does not hold this asset yet. Add the asset in your wallet, then claim again.",
  "claim:6":"This link does not match the drop. Ask the sender for the full link.",
  "clawback:3":"This drop is already closed, so there is nothing to take back. Refresh to see it.",
  "clawback:10":"This drop has not expired yet. You can take back what is left once it does.",
  "transfer:6":"That Stellar account does not exist yet. Check the address, or ask its owner to fund it with XLM first.",
  "transfer:10":"Your balance is too low to send that amount. Enter a smaller one.",
  "transfer:13":"That account cannot receive this asset yet. Ask its owner to add the asset in their wallet, or send XLM."
};
function explain(method:string,e:unknown){
  const text=e instanceof Error?e.message:String(e);
  const code=text.match(/Error\(Contract, #(\d+)\)/)?.[1];
  if(/^Stellar is busy/.test(text))return Error(text);
  if(/Account not found/i.test(text))return Object.assign(Error("This wallet has no XLM on Stellar Testnet yet, so it can’t send anything. Get free test XLM, then try again."),{code:"unfunded"});
  return Object.assign(Error(reasons[method+":"+code]??"Stellar could not run this transaction, so nothing was sent. Try again in a moment."),{code:method+":"+code});
}

export type Terms=Pick<DropState["terms"],"asset"|"occasion"|"per_slot"|"slots"|"expires_ms"|"metadata_hash">;
export const draftTerms=(d:Draft):Terms=>({asset:d.asset,occasion:d.occasion,per_slot:d.amount,slots:d.slots,
  expires_ms:d.expires,metadata_hash:hash(Buffer.from(d.note,"utf8"))});
function termsValue(t:Terms,linkKey?:Uint8Array) {
  const fields:Record<string,xdr.ScVal>={
    asset:addr(t.asset), blend:val(false), code_hash:empty, expires_ms:u64(t.expires_ms),
    link_key:linkKey?bytes(linkKey):empty, metadata_hash:bytes(t.metadata_hash), occasion:u32(t.occasion),
    per_slot:i128(t.per_slot), pq_key:empty, slots:u32(t.slots)
  };
  return xdr.ScVal.scvMap(Object.keys(fields).sort().map(k=>new xdr.ScMapEntry({key:symbol(k),val:fields[k]})));
}
export const createArgs=(creator:string,d:Draft,key:Keypair)=>[addr(creator),termsValue(draftTerms(d),key.rawPublicKey())];
// The batch contract runs `create` once for each item, under one approval.
export const batchArgs=(creator:string,vault:string,drops:[Draft,Keypair][])=>
  [addr(creator),addr(vault),xdr.ScVal.scvVec(drops.map(([d,key])=>createArgs(creator,d,key)[1]))];
// Everything on-chain that identifies a drop apart from its key. Link keys are derived from it.
export const keyMessage=(vault:string,creator:string,t:Terms)=>
  xdr.ScVal.scvVec([symbol("dropkey_key_v1"),digest(network),addr(vault),addr(creator),termsValue(t)]).toXdr();

// The vault checks this signature against the drop's link key, so it only works for one address.
const claimMessage=(vault:string,id:bigint,who:string)=>
  xdr.ScVal.scvVec([symbol("dropkey_link_v1"),digest(network),addr(vault),u64(id),addr(who)]).toXdr();
export const signClaim=(vault:string,id:bigint,who:string,key:Keypair):Uint8Array=>key.sign(claimMessage(vault,id,who));
export const validClaim=(vault:string,id:bigint,who:string,linkKey:Uint8Array,signature:Uint8Array)=>
  Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(Buffer.from(linkKey))).verify(claimMessage(vault,id,who),Buffer.from(signature));

export function claimArgs(vault:string,id:bigint,who:string,proof?:Keypair|Uint8Array) {
  const signature=proof instanceof Keypair?signClaim(vault,id,who,proof):proof;
  return [u64(id),addr(who),empty,signature?bytes(signature):empty];
}

export function transaction(source:Account,target:string,method:string,args:xdr.ScVal[],seconds=120) {
  return new TransactionBuilder(source,{fee:BASE_FEE,networkPassphrase:network})
    .addOperation(new Contract(target).call(method,...args)).setTimeout(seconds).build();
}

// The public RPC server turns simulations away when it is busy. They change nothing, so asking again is safe.
async function patient<T>(ask:()=>Promise<T>):Promise<T>{
  for(let wait=400;;wait*=2){
    try{return await ask();}
    catch(e){
      if(!/queue full|retry later|too many requests/i.test((e as Error)?.message??""))throw e;
      if(wait>3200)throw Error("Stellar is busy right now. Try again in a moment.");
      await new Promise(resolve=>setTimeout(resolve,wait*(1+Math.random())));
    }
  }
}
export async function simulate(target:string,method:string,args:xdr.ScVal[]) {
  // Simulation only. Channels supplies the actual fee-paying transaction source.
  const tx=transaction(new Account(Keypair.random().publicKey(),"0"),target,method,args);
  const sim=await patient(()=>server.simulateTransaction(tx));
  if(rpc.Api.isSimulationError(sim))throw explain(method,sim.error);
  if(!sim.result||rpc.Api.isSimulationRestore(sim))throw Error("This drop is archived on Stellar and must be restored first.");
  const {body}=new Contract(target).call(method,...args);
  if(body.type!=="invokeHostFunction")throw Error("Invalid operation");
  return {result:sim.result,func:body.value.hostFunction};
}
export async function read(target:string,method:string,...args:xdr.ScVal[]):Promise<unknown>{
  return scValToNative((await simulate(target,method,args)).result.retval);
}
// `hash` lets the page link to the transaction.
const outcome=(text:string,hash:string)=>Object.assign(Error(text),{hash});
export async function confirmed(h:string){
  if(!/^[a-f0-9]{64}$/i.test(h))throw Error("Missing transaction hash");
  for(let n=0;n<45;n++){
    // The transaction is already sent, so losing the connection here must not look like a failure.
    const r=await server.getTransaction(h).catch(()=>undefined);
    if(r?.status==="SUCCESS")return {hash:h,value:r.returnValue?scValToNative(r.returnValue):undefined,ledger:r.ledger};
    if(r?.status==="FAILED")throw outcome("Stellar rejected this transaction, so no money moved. Try again.",h);
    await new Promise(resolve=>setTimeout(resolve,1500));
  }
  throw outcome("Stellar has not confirmed this yet. Check the transaction before you try again, so you don’t send it twice.",h);
}
export async function submit(tx:Parameters<typeof server.sendTransaction>[0]){
  // Without a reply the transaction may still have arrived, so its hash decides.
  const result=await server.sendTransaction(tx).catch(()=>undefined);
  if(result&&!["PENDING","DUPLICATE"].includes(result.status))throw Error("Stellar did not accept this transaction, so nothing was sent. Try again in a moment.");
  return confirmed(Buffer.from(tx.hash()).toString("hex"));
}
export async function prepared(creator:string,target:string,method:string,args:xdr.ScVal[],seconds?:number){
  try{
    const tx=transaction(await server.getAccount(creator),target,method,args,seconds);
    return await patient(()=>server.prepareTransaction(tx));
  }
  catch(e){throw explain(method,e);}
}
