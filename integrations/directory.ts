// Finds the account a passkey opens. Runs on the server.
import {Address,StrKey,hash,scValToNative,xdr} from "@stellar/stellar-sdk";
import {Buffer} from "buffer";
import {Keypair,confirmed,network,server} from "./chain.ts";
import type {Account} from "../apps/web/lib/api.ts";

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

// Only a transaction that really created this passkey's account counts.
export async function created(credential:string,transaction:string):Promise<Account|undefined>{
  const contract=accountAddress(Buffer.from(credential,"hex"));
  const {value,ledger}=await confirmed(transaction);
  return value===contract?{contract,hash:transaction,ledger}:undefined;
}

// For accounts the directory has not stored: the first event of an account is its creation.
// Stellar's RPC keeps about a week of events and searches 10,000 ledgers at a time.
export async function findAccount(credential:string):Promise<Account|undefined>{
  const contract=accountAddress(Buffer.from(credential,"hex"));
  const instance=await server.getLedgerEntries(xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract:Address.fromString(contract).toScAddress(),key:xdr.ScVal.scvLedgerKeyContractInstance(),
    durability:xdr.ContractDataDurability.persistent})));
  if(!instance.entries.length)return;
  const {oldestLedger,latestLedger}=await server.getHealth() as {oldestLedger:number;latestLedger:number};
  for(let startLedger=oldestLedger+10;startLedger<latestLedger;startLedger+=9990){
    const {events}=await server.getEvents({startLedger,limit:1,filters:[{type:"contract",contractIds:[contract]}]});
    if(events[0])return created(credential,events[0].txHash);
  }
}
