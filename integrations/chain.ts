import { Account, Address, BASE_FEE, Contract, Keypair, Networks, StrKey, TransactionBuilder,
  hash, nativeToScVal as val, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import type { Activity, Draft, DropState } from "../apps/web/lib/api.ts";
import {salted,saltMark} from "../apps/web/lib/drops.ts";
import {isNotice,notice} from "../apps/web/lib/failure.ts";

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
export const newNonce=()=>crypto.getRandomValues(new Uint8Array(12));
// What the vault stores about a note. The nonce sits in the open, so the sender can read it back later.
export function noteData(note:string,nonce?:Uint8Array):Uint8Array{
  const text=Buffer.from(note,"utf8");
  if(!nonce)return hash(text);
  const start=Buffer.from([...saltMark,...nonce]);
  return new Uint8Array(Buffer.concat([start,hash(note?Buffer.concat([start,text]):text).subarray(0,16)]));
}
export const matches=(note:string,stored:Uint8Array)=>
  Buffer.from(noteData(note,salted(stored)?stored.subarray(4,16):undefined)).equals(Buffer.from(stored));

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
  if(isNotice(e))return e;
  const text=e instanceof Error?e.message:String(e);
  const code=text.match(/Error\(Contract, #(\d+)\)/)?.[1];
  return notice(reasons[method+":"+code]??"Stellar could not run this transaction, so nothing was sent. Try again in a moment.",{code:method+":"+code});
}

export type Terms=Pick<DropState["terms"],"asset"|"occasion"|"per_slot"|"slots"|"expires_ms"|"metadata_hash">;
export const draftTerms=(d:Draft):Terms=>({asset:d.asset,occasion:d.occasion,per_slot:d.amount,slots:d.slots,
  expires_ms:d.expires,metadata_hash:noteData(d.note,d.nonce)});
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
// Everything on-chain that identifies a drop apart from its key. Link keys are derived from it. A higher
// version gives every later link a new key.
export const linkVersion=3;
export const keyMessage=(vault:string,creator:string,t:Terms,version=linkVersion)=>
  xdr.ScVal.scvVec([...(version===1?[symbol("dropkey_key_v1")]:[symbol("dropkey_key"),u32(version)]),digest(network),addr(vault),addr(creator),termsValue(t)]).toXdr();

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

// `until` is when the transaction expires, in seconds. Two minutes from now if left out.
export function transaction(source:Account,target:string,method:string,args:xdr.ScVal[],until?:number) {
  return new TransactionBuilder(source,{fee:BASE_FEE,networkPassphrase:network})
    .addOperation(new Contract(target).call(method,...args)).setTimebounds(0,until??Math.floor(Date.now()/1000)+120).build();
}

// Stellar's RPC server says it is busy with an HTTP status, or with this JSON-RPC code inside a normal reply.
const busyCode=-32004,busyStatus=[429,502,503,504],longest=10000;
type Refused={code?:unknown;response?:{status?:number;headers?:{get?(name:string):string|null}&Record<string,unknown>}};
function busy(e:unknown){
  const {code,response}=(e??{}) as Refused;
  return code===busyCode||busyStatus.includes(response?.status??0);
}
// Retry-After is a number of seconds or a date.
export function retryAfter(e:unknown,now=Date.now()):number|undefined{
  const headers=(e as Refused)?.response?.headers,value=headers?.get?.("retry-after")??headers?.["retry-after"];
  if(typeof value!=="string"||!value.trim())return;
  const wait=/^\s*\d+\s*$/.test(value)?Number(value)*1000:Date.parse(value)-now;
  return Number.isFinite(wait)?Math.min(Math.max(wait,0),longest):undefined;
}
// Only for requests that change nothing, so asking again is safe.
export async function patient<T>(ask:()=>Promise<T>):Promise<T>{
  for(let wait=400;;wait*=2){
    try{return await ask();}
    catch(e){
      if(!busy(e))throw e;
      if(wait>3200)throw notice("Stellar is busy right now. Try again in a moment.",{code:"busy"});
      const pause=Math.max(retryAfter(e)??0,wait*(1+Math.random()));
      await new Promise(resolve=>setTimeout(resolve,pause));
    }
  }
}
export const latest=()=>patient(()=>server.getLatestLedger());
// The SDK's own account reader reports every failure as a missing account, even a busy server.
async function accountOf(address:string){
  const key=xdr.LedgerKey.account(new xdr.LedgerKeyAccount({accountId:Keypair.fromPublicKey(address).xdrPublicKey()}));
  const {entries:[entry]}=await patient(()=>server.getLedgerEntries(key));
  if(entry?.val.type!=="account")throw notice("This wallet has no XLM on Stellar Testnet yet, so it can’t send anything. Get free test XLM, then try again.",{code:"unfunded"});
  return new Account(address,String(entry.val.value.seqNum));
}
// One search covers 10,000 ledgers. Starting exactly that far back stops just before the newest one.
export const since=(sequence:number)=>Math.max(1,sequence-9990);
// Every claim an account made in the last hours, newest first. Stellar lists them oldest first, in pages.
export async function claimsOf(vault:string,account:string):Promise<Activity[]>{
  const filters=[{type:"contract" as const,contractIds:[vault],topics:[[symbol("DropClaimed").toXdr("base64"),"*",addr(account).toXdr("base64")]]}];
  const startLedger=since((await latest()).sequence),limit=1000,found:Activity[]=[];
  for(let cursor:string|undefined;;){
    const from=cursor;
    const page=await patient(()=>server.getEvents(from?{cursor:from,limit,filters}:{startLedger,limit,filters}));
    for(const event of page.events){
      const {paid,asset}=scValToNative(event.value);
      found.push({hash:event.txHash,id:scValToNative(event.topic[1]) as bigint,paid,asset});
    }
    if(page.events.length<limit||page.cursor===from)return found.reverse();
    cursor=page.cursor;
  }
}
// The public link keys of every drop in the vault, 200 drops at a time. Stellar leaves archived drops out.
export async function usedKeys(vault:string):Promise<Set<string>>{
  const contract=Address.fromString(vault).toScAddress(),durability=xdr.ContractDataDurability.persistent,found=new Set<string>();
  const entries=async(...keys:xdr.ScVal[])=>(await patient(()=>server.getLedgerEntries(...keys.map(key=>
    xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({contract,durability,key})))))).entries.flatMap(({val:entry})=>
    entry.type==="contractData"?[entry.value.val]:[]);
  const [instance]=await entries(xdr.ScVal.scvLedgerKeyContractInstance());
  if(instance?.type!=="scvContractInstance")throw notice("Dropkey couldn’t check the existing drops, so nothing was sent. Try again in a moment.");
  // The vault counts up from 1 and stores the next id. It has none before the first drop.
  const next=instance.value.storage?.find(({key})=>scValToNative(key)?.[0]==="NextId");
  const count=next?Number(scValToNative(next.val))-1:0;
  await Promise.all(Array.from({length:Math.ceil(count/200)},async(_,page)=>{
    const ids=Array.from({length:Math.min(200,count-page*200)},(_,i)=>BigInt(page*200+i+1));
    for(const record of await entries(...ids.map(id=>xdr.ScVal.scvVec([symbol("Record"),u64(id)])))){
      const key=scValToNative(record)?.terms?.link_key;
      if(key)found.add(Buffer.from(key).toString("hex"));
    }
  }));
  return found;
}
export async function simulate(target:string,method:string,args:xdr.ScVal[]) {
  // Simulation only. Channels supplies the actual fee-paying transaction source.
  const tx=transaction(new Account(Keypair.random().publicKey(),"0"),target,method,args);
  const sim=await patient(()=>server.simulateTransaction(tx));
  if(rpc.Api.isSimulationError(sim))throw explain(method,sim.error);
  if(!sim.result||rpc.Api.isSimulationRestore(sim))throw notice("This drop is archived on Stellar and must be restored first.");
  const {body}=new Contract(target).call(method,...args);
  if(body.type!=="invokeHostFunction")throw Error("Invalid operation");
  return {result:sim.result,func:body.value.hostFunction};
}
export async function read(target:string,method:string,...args:xdr.ScVal[]):Promise<unknown>{
  return scValToNative((await simulate(target,method,args)).result.retval);
}
// `hash` lets the page link to the transaction.
const outcome=(text:string,hash:string)=>notice(text,{hash});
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
  if(result&&!["PENDING","DUPLICATE"].includes(result.status))throw notice("Stellar did not accept this transaction, so nothing was sent. Try again in a moment.");
  return confirmed(Buffer.from(tx.hash()).toString("hex"));
}
export async function prepared(creator:string,target:string,method:string,args:xdr.ScVal[],until?:number){
  try{
    const tx=transaction(await accountOf(creator),target,method,args,until);
    return await patient(()=>server.prepareTransaction(tx));
  }
  catch(e){throw explain(method,e);}
}
