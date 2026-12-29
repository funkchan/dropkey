import { StellarWalletsKit as wallets } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { SmartAccountKit, IndexedDBStorage } from "smart-account-kit";
import QRCode from "qrcode";
import type { Chain, Config, DropState } from "../apps/web/lib/api.ts";
import {appOrigin} from "../apps/web/lib/origin.ts";
import {openAccount,resume,unfinished} from "./account.ts";
import { Keypair, TransactionBuilder, addr, claimArgs, confirmed, createArgs, empty,
  i128, matches, network, prepared, read, server, simulate, submit, u32, u64, url, xdr, scValToNative } from "./chain.ts";

let initialized=false;
// The smart account checks one context rule per authorized call. Rule 0 is its default passkey rule.
// A re-drop authorizes create plus the nested token transfer, so it needs two.
const calls=(node:xdr.SorobanAuthorizedInvocation):number=>node.subInvocations.reduce((n,child)=>n+calls(child),1);
export function connect(config:Config):Chain {
  const {vault,tokens,wasm,verifier}=config;
  let kit:SmartAccountKit|undefined;
  const origin=appOrigin(config.appUrl,location.href);
  const relay=origin+"/api/channels";
  const storage=new IndexedDBStorage();
  // A new account emits events when it is created, which gives its creation transaction.
  async function birth(contract:string){
    const {sequence}=await server.getLatestLedger();
    const {events}=await server.getEvents({startLedger:Math.max(1,sequence-10000),limit:1,filters:[{type:"contract",contractIds:[contract]}]});
    return events[0]&&{hash:events[0].txHash,ledger:events[0].ledger};
  }
  async function signed(owner:string,method:string,args:xdr.ScVal[]){
    const tx=await prepared(owner,vault,method,args);
    const {signedTxXdr}=await wallets.signTransaction(tx.toXdr(),{networkPassphrase:network,address:owner});
    const signed=TransactionBuilder.fromXdr(signedTxXdr,network);
    if(!signed.hash().every((byte:number,i:number)=>byte===tx.hash()[i]))throw Error("Wallet changed transaction");
    return submit(signed);
  }
  async function sponsored(target:string,method:string,args:xdr.ScVal[]){
    if(!kit)throw Error("Connect a passkey first.");
    const {func,result}=await simulate(target,method,args);
    if(result.auth.length!==1)throw Error("Unexpected authorization count");
    const auth=await kit.signAuthEntry(result.auth[0].toXdr("base64"),{
      contextRuleIds:Array(calls(result.auth[0].rootInvocation)).fill(0), expiration:(await server.getLatestLedger()).sequence+100
    });
    const res=await fetch(relay,{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({func:func.toXdr("base64"),auth:[auth]})});
    if(!res.ok)throw Error(res.status===429?"The gas sponsor is busy. Try again in a minute.":"The gas sponsor did not accept this. Try again in a minute.");
    return confirmed((await res.json()).hash);
  }
  async function get(id:bigint){
    const d=await read(vault,"get",u64(id)) as Omit<DropState,"id">|undefined;
    if(!d)throw Error("Drop not found on this deployment.");
    return {...d,id};
  }
  return {
    async wallet(){
      if(!initialized){wallets.init({modules:defaultModules()}); wallets.setNetwork(network); initialized=true;}
      return (await wallets.authModal()).address;
    },
    async passkey(mode){
      if(!wasm||!verifier)throw Error("Passkey contracts are not configured.");
      if(location.origin!==origin)throw Error("Passkeys only work on "+origin+". Open Dropkey there.");
      kit??=new SmartAccountKit({rpcUrl:url,rpId:new URL(origin).hostname,allowedOrigins:[origin],networkPassphrase:network,accountWasmHash:wasm,
        webauthnVerifierAddress:verifier,storage,relayerUrl:relay});
      let session;
      try{session=await kit.connectWallet(mode==="connect"?{prompt:true}:{});}
      catch(e){
        // The chosen passkey belongs to an account whose setup never finished.
        const pending=/not found on-chain/.test(String(e))&&await unfinished(kit);
        if(!pending)throw e;
        return resume(kit,storage,pending,birth);
      }
      if(session)return session.contractId;
      if(mode!=="new")throw Error("No saved passkey session. Connect your existing passkey.");
      return openAccount(kit,storage,birth);
    },
    async fund(draft,account){
      const creator=account||await this.wallet();
      const key=Keypair.random();
      const args=createArgs(creator,draft,key);
      const receipt=account?await sponsored(vault,"create",args):await signed(creator,"create",args);
      if(typeof receipt.value!=="bigint")throw Error("No drop ID returned. Check "+receipt.hash);
      // The fragment never reaches a server. It carries the key and the note, which only exists on-chain as a hash.
      const link=origin+"/claim/"+receipt.value+"#"+key.secret()+(draft.note?"."+encodeURIComponent(draft.note):"");
      return {url:link,hash:receipt.hash,qr:await QRCode.toDataURL(link,{width:256,margin:4})};
    },
    get,
    async owned(creator,offset){
      const n=Number(await read(vault,"count",addr(creator)))-offset;
      return Promise.all(Array.from({length:Math.min(10,Math.max(n,0))},async(_,i)=>{
        const id=await read(vault,"owned",addr(creator),u32(n-i-1));
        if(typeof id!=="bigint")throw Error("Index unavailable");
        return get(id);
      }));
    },
    async clawback(id,creator){
      const args=[u64(id),empty];
      const result=creator.startsWith("C")?await sponsored(vault,"clawback",args):await signed(creator,"clawback",args);
      return result.hash;
    },
    openLink(d,fragment){
      if(d.terms.code_hash)throw Error("This drop needs a separate code, which this page does not support yet.");
      const dot=fragment.indexOf(".");
      const seed=dot<0?fragment:fragment.slice(0,dot);
      if(d.terms.link_key){
        if(!seed)throw Error("This link is incomplete. Open the full link from the sender, including everything after the #.");
        let key:Keypair|undefined;
        try{key=Keypair.fromSecret(seed);}catch{/* reported below */}
        if(!key?.rawPublicKey().every((b:number,i:number)=>b===d.terms.link_key?.[i]))
          throw Error("This link does not match the drop. Ask the sender for the full link.");
      }
      let note="";
      try{note=dot<0?"":decodeURIComponent(fragment.slice(dot+1));}catch{/* an altered note is not shown */}
      return {seed,note:note&&matches(note,d.terms.metadata_hash)?note:""};
    },
    async claim(d,seed,account){
      const key=d.terms.link_key?Keypair.fromSecret(seed):undefined;
      return (await sponsored(vault,"claim",claimArgs(vault,d.id,account,key))).hash;
    },
    async balances(account){
      return Promise.all(Object.entries(tokens).map(async([name,asset]):Promise<[string,bigint]>=>{
        const amount=await read(asset,"balance",addr(account));
        if(typeof amount!=="bigint")throw Error("Invalid balance");
        return [name,amount];
      }));
    },
    async activity(account){
      const latest=await server.getLatestLedger();
      const page=await server.getEvents({startLedger:Math.max(1,latest.sequence-10000),limit:20,
        filters:[{type:"contract",contractIds:[vault],topics:[[xdr.ScVal.scvSymbol("DropClaimed").toXdr("base64"),"*",addr(account).toXdr("base64")]]}]});
      return [...page.events].reverse().map((event:{txHash:string;topic:readonly xdr.ScVal[];value:xdr.ScVal})=>{
        const {paid,asset}=scValToNative(event.value);
        return {hash:event.txHash,id:scValToNative(event.topic[1]),paid,asset};
      });
    },
    async send(account,asset,to,amount){
      try{addr(to);}catch{throw Error("That is not a valid Stellar address.");}
      return (await sponsored(asset,"transfer",[addr(account),addr(to),i128(amount)])).hash;
    }
  };
}
