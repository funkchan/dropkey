import { ChannelsClient } from "@openzeppelin/relayer-plugin-channels/dist/client";
import { Address, hash, xdr } from "@stellar/stellar-sdk";
import {addressCredential,allowedInvocation} from "../apps/web/lib/relay-policy.ts";
import {Buffer} from "buffer";
import {read,rpc,server} from "./chain.ts";
import {created,credentialOf} from "./directory.ts";
import {walletClaim} from "./wallet-claim.ts";
import type { Sponsor } from "../apps/web/lib/api.ts";

export {findAccount} from "./directory.ts";

function referencesVerifier(value:xdr.ScVal,verifier:string):boolean {
  if(value.type==="scvAddress")return Address.fromScVal(value).toString()===verifier;
  if(value.type==="scvVec")return value.value?.some((v:xdr.ScVal)=>referencesVerifier(v,verifier))??false;
  if(value.type==="scvMap")return value.value?.some((v:xdr.ScMapEntry)=>referencesVerifier(v.val,verifier))??false;
  return false;
}

const channels=(apiKey:string)=>new ChannelsClient({baseUrl:"https://channels.openzeppelin.com/testnet",apiKey,timeout:60000});
function landed({hash}:{hash:string|null}){
  if(typeof hash!=="string"||!/^[a-f0-9]{64}$/i.test(hash))throw Error("Channels returned no transaction hash");
  return hash;
}

// Recipients with an ordinary wallet sign the whole transaction. Channels wraps it and pays the fee.
async function sponsorWallet(envelope:unknown,vault:string,apiKey:string){
  const {tx,resourceFee}=walletClaim(envelope,vault);
  // A claim that would fail still costs its fee, so only one that works right now is sent.
  const sim=await server.simulateTransaction(tx);
  if(!rpc.Api.isSimulationSuccess(sim)||rpc.Api.isSimulationRestore(sim))throw Error("The claim would fail");
  if(resourceFee>2n*BigInt(sim.minResourceFee))throw Error("The claim's fee is too high");
  return {hash:landed(await channels(apiKey).submitTransaction({xdr:tx.toXdr()}))};
}

// Passkey calls carry one signed authorization. No fee bumps, user-selected networks or source-account credentials.
export const sponsor:Sponsor=async(body,config,apiKey)=>{
  if(body&&typeof body==="object"&&"xdr" in body)return sponsorWallet(body.xdr,config.vault,apiKey);
  const {func,auth}=body as {func:string;auth:string[]};
  let credential:string|undefined;
  if(typeof func!=="string"||!Array.isArray(auth)||auth.length!==1||typeof auth[0]!=="string")throw Error("Malformed request");
  const fn=xdr.HostFunction.fromXdr(func,"base64");
  const entry=xdr.SorobanAuthorizationEntry.fromXdr(auth[0],"base64");
  const root=entry.rootInvocation.function;
  const children=entry.rootInvocation.subInvocations;
  const credentials=entry.credentials;
  if(!addressCredential(credentials))throw Error("Unsupported credentials: "+credentials.type);
  const signer=Address.fromScAddress(credentials.value.address).toString();
  if(fn.type==="hostFunctionTypeCreateContractV2"){
    const creation=fn.value;
    if(!config.wasm||!config.verifier||creation.executable.type!=="contractExecutableWasm"||
       creation.executable.value.toXdr("hex")!==config.wasm||
       !(root.value instanceof xdr.CreateContractArgsV2)||!creation.equals(root.value)||children.length)throw Error("Account deployment not allowed");
    // Only sponsor constructors referencing the configured WebAuthn verifier.
    if(!creation.constructorArgs.some((a:xdr.ScVal)=>referencesVerifier(a,config.verifier)))throw Error("Account does not use the configured verifier");
    credential=credentialOf(creation.constructorArgs);
  }else{
    if(fn.type!=="hostFunctionTypeInvokeContract"||!(root.value instanceof xdr.InvokeContractArgs))throw Error("Unsupported host function");
    const call=fn.value;
    const target=Address.fromScAddress(call.contractAddress).toString();
    const name=call.functionName.toString();
    const args=call.args;
    const allowed=allowedInvocation(config.vault,Object.values(config.tokens),target,name,args.length);
    if(!allowed||!signer.startsWith("C")||!call.equals(root.value))throw Error("Invocation not allowed: "+name);
    if(name==="clawback"){
      const drop=await read(config.vault,"get",args[0]) as {creator:string}|undefined;
      if(drop?.creator!==signer||args[1].type!=="scvVoid")throw Error("Only the creator can claw back");
    }else if(Address.fromScVal(args[name==="claim"?1:0]).toString()!==signer)throw Error("Signer does not match the caller");
    const wasm=await server.getContractWasmByContractId(signer);
    if(Buffer.from(hash(wasm)).toString("hex")!==config.wasm)throw Error("Signer is not a Dropkey passkey account");
    if(children.length!==(name==="create"?1:0))throw Error("Unexpected nested calls");
    for(const child of children){
      const transfer=child.function.value;
      if(!(transfer instanceof xdr.InvokeContractArgs)||child.subInvocations.length||
        !Object.values(config.tokens).includes(Address.fromScAddress(transfer.contractAddress).toString())||
        transfer.functionName.toString()!=="transfer"||Address.fromScVal(transfer.args[0]).toString()!==signer||
        Address.fromScVal(transfer.args[1]).toString()!==config.vault)throw Error("Unexpected nested transfer");
    }
  }
  const transaction=landed(await channels(apiKey).submitSorobanTransaction({func,auth}));
  // Remembering the account is a convenience. The creation itself has already succeeded.
  const account=credential?await created(credential,transaction).catch(()=>undefined):undefined;
  return {hash:transaction,...(credential&&account&&{created:{credential,account}})};
};
