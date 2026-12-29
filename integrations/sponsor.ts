import { ChannelsClient } from "@openzeppelin/relayer-plugin-channels/dist/client/index.js";
import { Address, hash, xdr } from "@stellar/stellar-sdk";
import {Refusal,addressCredential,allowedInvocation} from "../apps/web/lib/relay-policy.ts";
import {Buffer} from "buffer";
import {read,server} from "./chain.ts";
import {accountAddress,created,credentialOf} from "./directory.ts";
import type { Sponsor } from "../apps/web/lib/api.ts";

function referencesVerifier(value:xdr.ScVal,verifier:string):boolean {
  if(value.type==="scvAddress")return Address.fromScVal(value).toString()===verifier;
  if(value.type==="scvVec")return value.value?.some((v:xdr.ScVal)=>referencesVerifier(v,verifier))??false;
  if(value.type==="scvMap")return value.value?.some((v:xdr.ScMapEntry)=>referencesVerifier(v.val,verifier))??false;
  return false;
}

export const channels=(apiKey:string)=>new ChannelsClient({baseUrl:"https://channels.openzeppelin.com/testnet",apiKey,timeout:60000});
export function landed({hash}:{hash:string|null}){
  if(typeof hash!=="string"||!/^[a-f0-9]{64}$/i.test(hash))throw new Refusal("no transaction hash");
  return hash;
}

// Passkey calls carry one signed authorization. No fee bumps, user-selected networks or source-account credentials.
export const sponsor:Sponsor=async(body,config,apiKey)=>{
  const {func,auth}=(body??{}) as {func:string;auth:string[]};
  let credential:string|undefined;
  if(typeof func!=="string"||!Array.isArray(auth)||auth.length!==1||typeof auth[0]!=="string")throw new Refusal("malformed request");
  const fn=xdr.HostFunction.fromXdr(func,"base64");
  const entry=xdr.SorobanAuthorizationEntry.fromXdr(auth[0],"base64");
  const root=entry.rootInvocation.function;
  const children=entry.rootInvocation.subInvocations;
  const credentials=entry.credentials;
  if(!addressCredential(credentials))throw new Refusal("unsupported credentials");
  const signer=Address.fromScAddress(credentials.value.address).toString();
  if(fn.type==="hostFunctionTypeCreateContractV2"){
    const creation=fn.value;
    if(!config.wasm||!config.verifier||creation.executable.type!=="contractExecutableWasm"||
       creation.executable.value.toXdr("hex")!==config.wasm||
       !(root.value instanceof xdr.CreateContractArgsV2)||!creation.equals(root.value)||children.length)throw new Refusal("account deployment not allowed");
    // Only sponsor constructors referencing the configured WebAuthn verifier.
    if(!creation.constructorArgs.some((a:xdr.ScVal)=>referencesVerifier(a,config.verifier)))throw new Refusal("wrong verifier");
    credential=credentialOf(creation.constructorArgs);
  }else{
    if(fn.type!=="hostFunctionTypeInvokeContract"||!(root.value instanceof xdr.InvokeContractArgs))throw new Refusal("unsupported call");
    const call=fn.value;
    const target=Address.fromScAddress(call.contractAddress).toString();
    const name=call.functionName.toString();
    const args=call.args;
    const allowed=allowedInvocation(config.vault,Object.values(config.tokens),target,name,args.length);
    if(!allowed||!signer.startsWith("C")||!call.equals(root.value))throw new Refusal("call not allowed");
    if(name==="clawback"){
      const drop=await read(config.vault,"get",args[0]) as {creator:string}|undefined;
      if(drop?.creator!==signer||args[1].type!=="scvVoid")throw new Refusal("not the creator");
    }else if(Address.fromScVal(args[name==="claim"?1:0]).toString()!==signer)throw new Refusal("not the caller");
    const wasm=await server.getContractWasmByContractId(signer);
    if(Buffer.from(hash(wasm)).toString("hex")!==config.wasm)throw new Refusal("not a passkey account");
    if(children.length!==(name==="create"?1:0))throw new Refusal("unexpected nested call");
    for(const child of children){
      const transfer=child.function.value;
      if(!(transfer instanceof xdr.InvokeContractArgs)||child.subInvocations.length||
        !Object.values(config.tokens).includes(Address.fromScAddress(transfer.contractAddress).toString())||
        transfer.functionName.toString()!=="transfer"||Address.fromScVal(transfer.args[0]).toString()!==signer||
        Address.fromScVal(transfer.args[1]).toString()!==config.vault)throw new Refusal("unexpected nested call");
    }
  }
  const transaction=landed(await channels(apiKey).submitSorobanTransaction({func,auth}));
  // Remembering the account is a convenience. The creation itself has already succeeded.
  const account=credential?await created(accountAddress(Buffer.from(credential,"hex")),transaction).catch(()=>undefined):undefined;
  return {hash:transaction,...(account&&{created:account})};
};
