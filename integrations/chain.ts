import { Account, Address, BASE_FEE, Contract, Keypair, Networks, TransactionBuilder,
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

export function createArgs(creator:string,d:Draft,key:Keypair) {
  const fields:Record<string,xdr.ScVal>={
    asset:addr(d.asset), blend:val(false), code_hash:empty, expires_ms:u64(d.expires),
    link_key:bytes(key.rawPublicKey()), metadata_hash:digest(d.note), occasion:u32(d.occasion),
    per_slot:i128(d.amount), pq_key:empty, slots:u32(d.slots)
  };
  return [addr(creator),xdr.ScVal.scvMap(Object.keys(fields).sort().map(k=>
    new xdr.ScMapEntry({key:symbol(k),val:fields[k]})))];
}

export function claimArgs(vault:string,id:bigint,who:string,key?:Keypair) {
  const message=xdr.ScVal.scvVec([symbol("dropkey_link_v1"),digest(network),addr(vault),u64(id),addr(who)]);
  return [u64(id),addr(who),empty,key?bytes(key.sign(message.toXdr())):empty];
}

export function transaction(source:Account,target:string,method:string,args:xdr.ScVal[]) {
  return new TransactionBuilder(source,{fee:BASE_FEE,networkPassphrase:network})
    .addOperation(new Contract(target).call(method,...args)).setTimeout(120).build();
}

export async function simulate(target:string,method:string,args:xdr.ScVal[]) {
  // Simulation only. Channels supplies the actual fee-paying transaction source.
  const tx=transaction(new Account(Keypair.random().publicKey(),"0"),target,method,args);
  const sim=await server.simulateTransaction(tx);
  if(!rpc.Api.isSimulationSuccess(sim)||!sim.result||rpc.Api.isSimulationRestore(sim))
    throw Error("Simulation failed or archived state needs restoration.");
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
  return server.prepareTransaction(transaction(await server.getAccount(creator),target,method,args));
}
