import {Address,FeeBumpTransaction,TransactionBuilder,rpc} from "@stellar/stellar-sdk";
import {Refusal} from "../apps/web/lib/relay-policy.ts";
import type {Config} from "../apps/web/lib/api.ts";
import {Keypair,network,server} from "./chain.ts";
import {channels,landed} from "./sponsor.ts";

// Real claims cost about 50,000 stroops. This leaves room for busy ledgers.
export const maxFee=500_000n;
// Channels refuses anything that stays valid for more than a minute.
export const maxSeconds=60;

// The one transaction from an ordinary wallet that Dropkey pays for: a claim on the vault, signed by the
// account it pays, on testnet, with a small fee and about a minute to live.
export function walletClaim(envelope:unknown,vault:string,now=Date.now()){
  if(typeof envelope!=="string")throw new Refusal("malformed request");
  let tx;
  try{tx=TransactionBuilder.fromXdr(envelope,network);}catch{throw new Refusal("malformed request");}
  if(tx instanceof FeeBumpTransaction)throw new Refusal("not a single claim");
  const [op,...more]=tx.operations;
  if(more.length||op?.type!=="invokeHostFunction"||(op.source&&op.source!==tx.source)||tx.memo.type!=="none")throw new Refusal("not a single claim");
  if(op.func.type!=="hostFunctionTypeInvokeContract")throw new Refusal("unsupported call");
  const call=op.func.value;
  if(!vault||Address.fromScAddress(call.contractAddress).toString()!==vault||call.functionName.toString()!=="claim"||call.args.length!==4)throw new Refusal("call not allowed");
  if(Address.fromScVal(call.args[1]).toString()!==tx.source)throw new Refusal("pays someone else");
  // The network passphrase is part of the hash, so a signature for another network fails here.
  const [signature,...others]=tx.signatures;
  if(!signature||others.length||!/^G/.test(tx.source)||!Keypair.fromPublicKey(tx.source).verify(tx.hash(),signature.signature.toBytes()))throw new Refusal("not signed by the claimant");
  for(const {credentials,rootInvocation} of op.auth??[]){
    const authorized=rootInvocation.function;
    if(credentials.type!=="sorobanCredentialsSourceAccount"||rootInvocation.subInvocations.length||
      authorized.type!=="sorobanAuthorizedFunctionTypeContractFn"||!call.equals(authorized.value))throw new Refusal("unexpected authorization");
  }
  const until=Number(tx.timeBounds?.maxTime??0)*1000;
  if(until&&until<=now)throw new Refusal("expired");
  if(!until||until>now+maxSeconds*1000)throw new Refusal("open too long");
  const envelopeValue=tx.toEnvelope();
  if(envelopeValue.type!=="envelopeTypeTx"||envelopeValue.value.tx.ext.type!=="sorobanData")throw new Refusal("not prepared");
  const resourceFee=BigInt(envelopeValue.value.tx.ext.value.resourceFee),fee=BigInt(tx.fee);
  if(fee>maxFee||resourceFee>maxFee)throw new Refusal("fee too high");
  return {tx,account:tx.source,hash:Buffer.from(tx.hash()).toString("hex"),fee:fee>resourceFee?fee:resourceFee};
}

// `admit` counts the attempt against the account. `reserve` books the fee and remembers the hash.
export type Gate={admit(account:string):Promise<boolean>|boolean; reserve(hash:string,fee:number):Promise<Booking>|Booking};
export type Booking="ok"|"repeated"|"spent";
export async function sponsorClaim(envelope:unknown,config:Config,apiKey:string,gate:Gate):Promise<{hash:string}|"busy"|"repeated"|"spent">{
  const {tx,account,hash,fee}=walletClaim(envelope,config.vault);
  if(!await gate.admit(account))return "busy";
  // A claim that would fail still costs its fee, so only one that works right now is sent.
  const sim=await server.simulateTransaction(tx);
  if(!rpc.Api.isSimulationSuccess(sim)||rpc.Api.isSimulationRestore(sim))throw new Refusal("would fail");
  // Nobody can book far more of the daily budget than their claim costs.
  if(fee>2n*BigInt(sim.minResourceFee)+1000n)throw new Refusal("fee too high");
  // Booked before it is sent and never given back, so failed submissions count too.
  const booked=await gate.reserve(hash,Number(fee));
  if(booked!=="ok")return booked;
  return {hash:landed(await channels(apiKey).submitTransaction({xdr:tx.toXdr()}))};
}
