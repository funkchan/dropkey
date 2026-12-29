// Finds the account a passkey opens. Runs on the server.
import {Address,StrKey,hash,scValToNative,xdr} from "@stellar/stellar-sdk";
import {Buffer} from "buffer";
// The same checks the browser library makes, from the same version. It does not export them by name.
import {verifyAssertionClaims,verifyFreshAssertion} from "./node_modules/smart-account-kit/dist/kit/wallet-provenance.js";
import {Keypair,confirmed,network,read,server,u32} from "./chain.ts";
import type {Account,Config} from "../apps/web/lib/api.ts";

// smart-account-kit deploys every account from this public, sign-only identity, with the hash of the
// passkey's credential ID as salt. The address therefore follows from the credential ID.
const deployer=Keypair.fromRawEd25519Seed(hash(Buffer.from("openzeppelin-smart-account-kit"))).publicKey();
export function accountAddress(credential:Uint8Array){
  const preimage=xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({
    networkId:hash(Buffer.from(network)),
    contractIdPreimage:xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({
      address:Address.fromString(deployer).toScAddress(),salt:hash(Buffer.from(credential))}))}));
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

// An account's first signer is ["External", verifier, public key (65 bytes) + credential ID].
export function credentialOf(constructorArgs:readonly xdr.ScVal[]):string|undefined{
  const key=constructorArgs[0]&&scValToNative(constructorArgs[0])?.[0]?.[2];
  return key instanceof Uint8Array&&key.length>65?Buffer.from(key.subarray(65)).toString("hex"):undefined;
}

// Only a transaction that really created this account counts.
export async function created(contract:string,transaction:string):Promise<Account|undefined>{
  const {value,ledger}=await confirmed(transaction);
  return value===contract?{contract,hash:transaction,ledger}:undefined;
}

async function instanceOf(contract:string){
  const {entries}=await server.getLedgerEntries(xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract:Address.fromString(contract).toScAddress(),key:xdr.ScVal.scvLedgerKeyContractInstance(),
    durability:xdr.ContractDataDurability.persistent})));
  return entries[0];
}

// The account of a passkey that has just signed `challenge` for this site, or nothing. The address follows
// from the credential ID and the public key comes from the account itself, so the caller supplies neither.
export async function provenAccount(response:unknown,challenge:string,origin:string,config:Pick<Config,"wasm"|"verifier">):Promise<string|undefined>{
  const answer=response as Parameters<typeof verifyFreshAssertion>[0];
  const policy={expectedChallenge:challenge,rpId:new URL(origin).hostname,allowedOrigins:[origin],requireUserVerification:true};
  // Everything that needs no network is checked first.
  if(!verifyAssertionClaims(answer,policy).ok)return;
  const credential=Buffer.from(answer.id.replace(/-/g,"+").replace(/_/g,"/"),"base64");
  if(credential.length<16||credential.length>1023)return;
  const contract=accountAddress(credential);
  if(!await instanceOf(contract))return;
  const code=Buffer.from(hash(await server.getContractWasmByContractId(contract))).toString("hex");
  if(code!==config.wasm)return;
  const {signers}=await read(contract,"get_context_rule",u32(0)) as {signers:[string,string,Uint8Array][]};
  const signer=signers.find(([kind,verifier,data])=>kind==="External"&&verifier===config.verifier&&
    data?.length>65&&credential.equals(Buffer.from(data.subarray(65))));
  if(!signer)return;
  const proof=await verifyFreshAssertion(answer,{...policy,expectedCredentialId:answer.id,publicKey:new Uint8Array(signer[2].subarray(0,65))});
  return proof.ok?contract:undefined;
}

// For accounts the directory has not stored: the first event of an account is its creation.
// Stellar's RPC keeps about a week of events and searches 10,000 ledgers at a time.
export async function findAccount(contract:string):Promise<Account|undefined>{
  const {oldestLedger,latestLedger}=await server.getHealth() as {oldestLedger:number;latestLedger:number};
  for(let startLedger=oldestLedger+10;startLedger<latestLedger;startLedger+=9990){
    const {events}=await server.getEvents({startLedger,limit:1,filters:[{type:"contract",contractIds:[contract]}]});
    if(events[0])return created(contract,events[0].txHash);
  }
}
