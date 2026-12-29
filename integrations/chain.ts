import { Account, Address, BASE_FEE, Contract, Keypair, Networks, StrKey, TransactionBuilder,
  hash, nativeToScVal as val, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import type { Draft } from "../apps/web/lib/api.ts";

export { Address, Keypair, Networks, TransactionBuilder, rpc, scValToNative, xdr };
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
  "create:10":"This wallet does not have enough of that asset to fund the drop.",
  "create:13":"This wallet has no trustline for that asset. Add it in your wallet first.",
  "claim:3":"This drop has already been fully claimed.",
  "claim:4":"This drop has expired.",
  "claim:5":"You already claimed this drop.",
  "claim:13":"Your wallet has no trustline for this asset. Add it in your wallet, then claim again.",
  "claim:6":"This link does not match the drop. Ask the sender for the full link.",
  "clawback:3":"This drop is already closed.",
  "clawback:10":"This drop has not expired yet.",
  "transfer:6":"That Stellar account does not exist yet.",
  "transfer:10":"There is not enough balance to send that amount.",
  "transfer:13":"The destination has no trustline for that asset."
};
function explain(method:string,e:unknown){
  const text=e instanceof Error?e.message:String(e);
  const code=text.match(/Error\(Contract, #(\d+)\)/)?.[1];
  if(/^Stellar is busy/.test(text))return Error(text);
  if(/Account not found/i.test(text))return Error("This wallet is not funded on Stellar Testnet yet. Fund it with Friendbot and try again.");
  return Object.assign(Error(reasons[method+":"+code]??"Stellar could not run this transaction."+(code?" Contract error "+code+".":" Try again in a moment.")),{code:method+":"+code});
}

export function createArgs(creator:string,d:Draft,key:Keypair) {
  const fields:Record<string,xdr.ScVal>={
    asset:addr(d.asset), blend:val(false), code_hash:empty, expires_ms:u64(d.expires),
    link_key:bytes(key.rawPublicKey()), metadata_hash:digest(d.note), occasion:u32(d.occasion),
    per_slot:i128(d.amount), pq_key:empty, slots:u32(d.slots)
  };
  return [addr(creator),xdr.ScVal.scvMap(Object.keys(fields).sort().map(k=>
    new xdr.ScMapEntry({key:symbol(k),val:fields[k]})))];
}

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

export function transaction(source:Account,target:string,method:string,args:xdr.ScVal[]) {
  return new TransactionBuilder(source,{fee:BASE_FEE,networkPassphrase:network})
    .addOperation(new Contract(target).call(method,...args)).setTimeout(120).build();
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
export async function confirmed(h:string){
  if(!/^[a-f0-9]{64}$/i.test(h))throw Error("Missing transaction hash");
  for(let n=0;n<45;n++){
    const r=await server.getTransaction(h);
    if(r.status==="SUCCESS")return {hash:h,value:r.returnValue?scValToNative(r.returnValue):undefined,ledger:r.ledger};
    if(r.status==="FAILED")throw Error("Transaction failed: "+expert(h));
    await new Promise(resolve=>setTimeout(resolve,1500));
  }
  throw Error("Confirmation pending. Check before retrying: "+expert(h));
}
export async function submit(tx:Parameters<typeof server.sendTransaction>[0]){
  const result=await server.sendTransaction(tx);
  if(!["PENDING","DUPLICATE"].includes(result.status))throw Error("Submission rejected: "+result.status);
  return confirmed(result.hash);
}
export async function prepared(creator:string,target:string,method:string,args:xdr.ScVal[]){
  try{
    const tx=transaction(await server.getAccount(creator),target,method,args);
    return await patient(()=>server.prepareTransaction(tx));
  }
  catch(e){throw explain(method,e);}
}
