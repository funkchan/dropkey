import { StellarWalletsKit as wallets } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { SmartAccountKit, IndexedDBStorage } from "smart-account-kit";
import QRCode from "qrcode";
import type { Chain, Config, DropState, Progress } from "../apps/web/lib/api.ts";
import {appOrigin} from "../apps/web/lib/origin.ts";
import {openAccount,resume,unfinished} from "./account.ts";
import {boundFragment,openFragment,openLink} from "./links.ts";
import {theme,walletIcon} from "./wallets.ts";
import { Keypair, TransactionBuilder, addr, claimArgs, confirmed, createArgs, empty,
  i128, network, prepared, read, server, simulate, submit, u32, u64, url, xdr, scValToNative } from "./chain.ts";

let initialized=false;
// One search covers 10,000 ledgers. Starting exactly that far back stops just before the newest one.
const since=(latest:number)=>Math.max(1,latest-9990);
// Wallets describe a refusal in their own words. SEP-43 wallets also use code -4.
async function approval<T>(request:Promise<T>):Promise<T>{
  try{return await request;}
  catch(e){
    const {code,message}=(e??{}) as {code?:number;message?:string};
    if(code!==-4&&!/reject|declin|cancel|denied|closed/i.test(message??""))throw e;
    throw Object.assign(Error("You cancelled the wallet request. Nothing was sent."),{code:"cancelled"});
  }
}
// The smart account checks one context rule per authorized call. Rule 0 is its default passkey rule.
// A re-drop authorizes create plus the nested token transfer, so it needs two.
const calls=(node:xdr.SorobanAuthorizedInvocation):number=>node.subInvocations.reduce((n,child)=>n+calls(child),1);
// `report` says who the user is waiting for: their passkey, their wallet or Stellar.
export function connect(config:Config,report:(progress:Progress)=>void=()=>{}):Chain {
  const {vault,tokens,wasm,verifier}=config;
  let kit:SmartAccountKit|undefined;
  const origin=appOrigin(config.appUrl,location.href);
  const relay=origin+"/api/channels";
  const storage=new IndexedDBStorage();
  // A new account emits events when it is created, which gives its creation transaction.
  async function birth(contract:string){
    const {sequence}=await server.getLatestLedger();
    const {events}=await server.getEvents({startLedger:since(sequence),limit:1,filters:[{type:"contract",contractIds:[contract]}]});
    return events[0]&&{hash:events[0].txHash,ledger:events[0].ledger};
  }
  const ask=async<T>(prompt:Promise<T>)=>{const answer=await prompt;report("stellar");return answer;};
  const claimUrl=(id:bigint,fragment:string)=>origin+"/claim/"+id+"#"+fragment;
  async function signed(owner:string,method:string,args:xdr.ScVal[]){
    const tx=await prepared(owner,vault,method,args);
    report("wallet");
    const {signedTxXdr}=await approval(wallets.signTransaction(tx.toXdr(),{networkPassphrase:network,address:owner}));
    report("stellar");
    const signed=TransactionBuilder.fromXdr(signedTxXdr,network);
    if(!signed.hash().every((byte:number,i:number)=>byte===tx.hash()[i]))throw Error("Wallet changed transaction");
    return submit(signed);
  }
  async function claims(account:string){
    const latest=await server.getLatestLedger();
    const page=await server.getEvents({startLedger:since(latest.sequence),limit:20,
      filters:[{type:"contract",contractIds:[vault],topics:[[xdr.ScVal.scvSymbol("DropClaimed").toXdr("base64"),"*",addr(account).toXdr("base64")]]}]});
    return [...page.events].reverse().map((event:{txHash:string;topic:readonly xdr.ScVal[];value:xdr.ScVal})=>{
      const {paid,asset}=scValToNative(event.value);
      return {hash:event.txHash,id:scValToNative(event.topic[1]) as bigint,paid,asset};
    });
  }
  // `landed` finds the transaction when it succeeded but the sponsor's reply was lost.
  async function sponsored(target:string,method:string,args:xdr.ScVal[],landed?:()=>Promise<string|undefined>){
    if(!kit)throw Error("Connect a passkey first.");
    const {func,result}=await simulate(target,method,args);
    if(result.auth.length!==1)throw Error("Unexpected authorization count");
    const auth=await kit.signAuthEntry(result.auth[0].toXdr("base64"),{
      contextRuleIds:Array(calls(result.auth[0].rootInvocation)).fill(0), expiration:(await server.getLatestLedger()).sequence+100
    });
    const res=await fetch(relay,{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({func:func.toXdr("base64"),auth:[auth]})});
    const found=res.ok||res.status===429?undefined:await landed?.();
    if(found)return confirmed(found);
    if(!res.ok)throw Error(res.status===429?"The gas sponsor is busy. Try again in a minute.":"The gas sponsor did not accept this. Try again in a minute.");
    return confirmed((await res.json()).hash);
  }
  async function get(id:bigint){
    const d=await read(vault,"get",u64(id)) as Omit<DropState,"id">|undefined;
    if(!d)throw Object.assign(Error("This link doesn't point to a drop."),{code:"missing"});
    return {...d,id};
  }
  return {
    async wallet(){
      if(!initialized){
        const modules=defaultModules();
        for(const wallet of modules)wallet.productIcon=walletIcon(wallet);
        wallets.init({modules,theme}); wallets.setNetwork(network); initialized=true;
      }
      return (await approval(wallets.authModal())).address;
    },
    async passkey(mode){
      if(!wasm||!verifier)throw Error("Passkey contracts are not configured.");
      if(location.origin!==origin)throw Error("Passkeys only work on "+origin+". Open Dropkey there.");
      kit??=new SmartAccountKit({rpcUrl:url,rpId:new URL(origin).hostname,allowedOrigins:[origin],networkPassphrase:network,accountWasmHash:wasm,
        webauthnVerifierAddress:verifier,storage,relayerUrl:relay,
        webAuthn:{
          startRegistration:options=>{report("passkey");return ask(startRegistration(options));},
          startAuthentication:options=>{report("passkey");return ask(startAuthentication(options));}
        },
        // The default indexer is a third party that would receive passkey IDs. The page policy blocks it too.
        indexerUrl:false});
      let session;
      try{session=await kit.connectWallet(mode==="connect"?{prompt:true}:mode==="switch"?{fresh:true}:{});}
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
      const link=claimUrl(receipt.value,openFragment(key,draft.note));
      return {url:link,hash:receipt.hash,qr:await QRCode.toDataURL(link,{width:512,margin:4,color:{dark:"#0f172a",light:"#faf9f6"}})};
    },
    // One drop per distinct amount, one slot per recipient. The link key signs each recipient's
    // claim and is then dropped, so nobody can sign for another address.
    async payout(draft,rows,onFunded){
      const creator=await this.wallet();
      const groups=new Map<bigint,string[]>();
      for(const {to,amount} of rows)groups.set(amount,[...groups.get(amount)??[],to]);
      let funded=0;
      for(const [amount,recipients] of groups){
        const key=Keypair.random();
        const {value:id,hash}=await signed(creator,"create",createArgs(creator,{...draft,amount,slots:recipients.length},key)).catch(e=>{
          if(e.code!=="cancelled"||!funded)throw e;
          throw Error("You cancelled this wallet request. The "+(funded===1?"payment":funded+" payments")+" funded before it "+(funded===1?"is":"are")+" not affected.");
        });
        if(typeof id!=="bigint")throw Error("No drop ID returned. Check "+hash);
        funded+=recipients.length;
        onFunded(recipients.map(to=>({to,amount,id,hash,url:claimUrl(id,boundFragment(vault,id,to,key,draft.note))})));
      }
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
    openLink:(d,fragment)=>openLink(vault,d,fragment),
    async claim(d,link,account){
      if(link.bound&&link.bound.to!==account)throw Error("This payment is reserved for "+link.bound.to+". You are signed in as "+account+".");
      const args=claimArgs(vault,d.id,account,link.bound?.signature??(link.seed?Keypair.fromSecret(link.seed):undefined));
      return (account.startsWith("C")?await sponsored(vault,"claim",args,async()=>(await claims(account)).find(c=>c.id===d.id)?.hash):await signed(account,"claim",args)).hash;
    },
    async balances(account){
      return Promise.all(Object.entries(tokens).map(async([name,asset]):Promise<[string,bigint]>=>{
        const amount=await read(asset,"balance",addr(account));
        if(typeof amount!=="bigint")throw Error("Invalid balance");
        return [name,amount];
      }));
    },
    activity:claims,
    async send(account,asset,to,amount){
      try{addr(to);}catch{throw Error("That is not a valid Stellar address.");}
      return (await sponsored(asset,"transfer",[addr(account),addr(to),i128(amount)])).hash;
    }
  };
}
