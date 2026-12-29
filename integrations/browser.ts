import { StellarWalletsKit as wallets } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { SmartAccountKit, IndexedDBStorage } from "smart-account-kit";
import QRCode from "qrcode";
import { Buffer } from "buffer";
import type { Chain, Config, Draft, DropState, Payment, Progress } from "../apps/web/lib/api.ts";
import {connected,keepWallet,remember} from "../apps/web/lib/memory.ts";
import {perApproval} from "../apps/web/payouts.ts";
import {appOrigin} from "../apps/web/lib/origin.ts";
import {openAccount,resume,unfinished} from "./account.ts";
import {linkKey,linkMessage,messageSecret} from "./keys.ts";
import {boundFragment,openFragment,openLink} from "./links.ts";
import {operable,theme,walletIcon} from "./wallets.ts";
import { Keypair, TransactionBuilder, addr, batchArgs, claimArgs, confirmed, createArgs, draftTerms, empty,
  hash, i128, network, prepared, read, server, simulate, submit, u32, u64, url, xdr, scValToNative } from "./chain.ts";

let initialized=false;
// The picker draws its rows before it listens for a choice, and looks for installed wallets in between. A quick
// click was lost there, so the wallets are found before it opens.
let installed:ReturnType<typeof wallets.refreshSupportedWallets>|undefined;
function prepare(){
  if(initialized)return;
  const modules=defaultModules(),find=wallets.refreshSupportedWallets;
  for(const wallet of modules)wallet.productIcon=walletIcon(wallet);
  wallets.init({modules,theme});wallets.setNetwork(network);
  wallets.refreshSupportedWallets=()=>installed??=find.call(wallets);
  const id=connected()?.id;
  if(id)wallets.setWallet(id);
  initialized=true;
}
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
  const {vault,batch,tokens,wasm,verifier}=config;
  let kit:SmartAccountKit|undefined;
  // Signing in already asks for the passkey, so the link secret comes from that same prompt.
  let signingIn=false,derived:Uint8Array|undefined;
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
  // The secrets link keys are made from, by account. They last as long as the page and are never stored.
  const secrets=new Map<string,Uint8Array>();
  // A passkey can produce the same secret each time through the browser's PRF extension.
  const prf={prf:{eval:{first:hash(Buffer.from("dropkey-links-v1:"+vault))}}} as AuthenticationExtensionsClientInputs;
  type Assertion=Parameters<typeof startAuthentication>[0];
  async function assertion(options:Assertion,derive:boolean){
    report("passkey");
    const answer=await ask(startAuthentication(derive?{...options,optionsJSON:{...options.optionsJSON,extensions:{...options.optionsJSON.extensions,...prf}}}:options));
    const results=answer.clientExtensionResults as {prf?:{results?:{first?:ArrayBuffer}}};
    const first=results.prf?.results?.first;
    delete results.prf;
    return {answer,secret:first&&new Uint8Array(first)};
  }
  async function passkeySecret(){
    const able=await (PublicKeyCredential as unknown as {getClientCapabilities?():Promise<Record<string,boolean>>}).getClientCapabilities?.();
    if(!kit?.credentialId||!able?.["extension:prf"])return;
    const challenge=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
    return (await assertion({optionsJSON:{challenge,rpId:new URL(origin).hostname,userVerification:"required",
      allowCredentials:[{id:kit.credentialId,type:"public-key"}]}},true)).secret;
  }
  async function walletSecret(owner:string){
    report("links");prepare();
    const message=linkMessage(origin,vault);
    try{return messageSecret(owner,message,(await approval(wallets.signMessage(message,{networkPassphrase:network,address:owner}))).signedMessage);}
    catch(e){
      if((e as {code?:unknown}).code==="cancelled")throw e;
      // Some wallets cannot sign messages. Their links work, but cannot be made again.
    }
  }
  async function secretOf(owner:string){
    const secret=secrets.get(owner)??await (owner.startsWith("C")?passkeySecret():walletSecret(owner));
    if(secret)secrets.set(owner,secret);
    return secret;
  }
  const newKey=async(secret:Uint8Array|undefined,owner:string,draft:Draft)=>
    secret?linkKey(secret,vault,owner,draftTerms(draft)):Keypair.random();
  const claimUrl=(id:bigint,fragment:string)=>origin+"/claim/"+id+"#"+fragment;
  async function signature(owner:string,target:string,method:string,args:xdr.ScVal[],seconds?:number){
    const tx=await prepared(owner,target,method,args,seconds);
    report("wallet");prepare();
    const {signedTxXdr}=await approval(wallets.signTransaction(tx.toXdr(),{networkPassphrase:network,address:owner}));
    report("stellar");
    const signed=TransactionBuilder.fromXdr(signedTxXdr,network);
    if(!signed.hash().every((byte:number,i:number)=>byte===tx.hash()[i]))throw Error("Your wallet changed the transaction, so nothing was sent. Try again, or use another wallet.");
    return signed;
  }
  const signed=async(owner:string,method:string,args:xdr.ScVal[],target=vault)=>submit(await signature(owner,target,method,args));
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
    return relayed({func:func.toXdr("base64"),auth:[auth]},landed);
  }
  async function relayed(body:object,landed?:()=>Promise<string|undefined>){
    const res=await fetch(relay,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}).catch(()=>undefined);
    if(res?.ok)return confirmed((await res.json()).hash);
    const found=res?.status===429?undefined:await landed?.();
    if(found)return confirmed(found);
    throw Object.assign(Error(res?.status===429?"Many people are claiming right now, so the fee sponsor is busy. Nothing was sent. Try again in a minute.":
      // A lost reply can hide a success. A claim is checked above and works once, but other calls could pay twice.
      landed?"The fee sponsor didn’t accept this, so nothing was sent. Try again in a minute.":
      "The fee sponsor didn’t confirm this. Refresh to see if it went through before you try again."),{code:"sponsor"});
  }
  async function get(id:bigint){
    const d=await read(vault,"get",u64(id)) as Omit<DropState,"id">|undefined;
    if(!d)throw Object.assign(Error("This link doesn't point to a drop."),{code:"missing"});
    return {...d,id};
  }
  return {
    async wallet(){
      prepare();
      await wallets.refreshSupportedWallets();
      const {address}=await approval(operable(()=>wallets.authModal()));
      keepWallet({address,id:wallets.selectedModule.productId});
      return address;
    },
    async passkey(mode){
      if(!wasm||!verifier)throw Error("Passkey contracts are not configured.");
      if(location.origin!==origin)throw Error("Passkeys only work on "+origin+". Open Dropkey there.");
      kit??=new SmartAccountKit({rpcUrl:url,rpId:new URL(origin).hostname,allowedOrigins:[origin],networkPassphrase:network,accountWasmHash:wasm,
        webauthnVerifierAddress:verifier,storage,relayerUrl:relay,
        webAuthn:{
          // Many passkeys only produce link secrets later if they were created with the extension.
          startRegistration:options=>{report("passkey");return ask(startRegistration({...options,
            optionsJSON:{...options.optionsJSON,extensions:{...options.optionsJSON.extensions,prf:{}} as AuthenticationExtensionsClientInputs}}));},
          startAuthentication:async options=>{
            const {answer,secret}=await assertion(options,signingIn);
            if(signingIn)derived=secret;
            return answer;
          }
        },
        // Finds accounts made on another device. This is Dropkey's own lookup, at /api/lookup.
        indexerUrl:origin});
      let session;
      derived=undefined;signingIn=true;
      try{session=await kit.connectWallet(mode==="connect"?{prompt:true}:mode==="switch"?{fresh:true}:{});}
      catch(e){
        const absent=/not found on-chain/.test(String(e));
        // The chosen passkey belongs to an account whose setup never finished.
        const pending=absent&&await unfinished(kit);
        if(pending)return resume(kit,storage,pending,birth);
        if(absent)throw Error("This passkey has no Dropkey account yet. Claim a drop to create one, or choose another passkey.");
        const {name}=e as Error;
        if(name==="IndexerError")throw Error("Dropkey couldn’t look up your account just now. Try again in a minute.");
        if(name==="WalletProvenanceError")throw Error("This account can’t be opened on a new device. Open Dropkey on the device you first claimed with.");
        throw e;
      }finally{signingIn=false;}
      if(session){
        if(derived)secrets.set(session.contractId,derived);
        return session.contractId;
      }
      if(mode!=="new")throw Error("No account is open on this device. Sign in with your passkey.");
      return openAccount(kit,storage,birth);
    },
    async fund(draft,creator){
      const secret=await secretOf(creator),key=await newKey(secret,creator,draft);
      const args=createArgs(creator,draft,key);
      const receipt=creator.startsWith("C")?await sponsored(vault,"create",args):await signed(creator,"create",args);
      if(typeof receipt.value!=="bigint")throw Error("The drop was funded, but Stellar’s reply was incomplete. Open your dashboard to get its link.");
      remember(vault,receipt.value,{note:draft.note});
      const link=claimUrl(receipt.value,openFragment(key,draft.note));
      return {url:link,hash:receipt.hash,qr:await this.qr(link),recoverable:!!secret};
    },
    qr:link=>QRCode.toDataURL(link,{width:512,margin:4,color:{dark:"#0f172a",light:"#faf9f6"}}),
    // One drop per distinct amount, one slot per recipient. The link key signs each recipient's claim
    // and stays with the sender, so nobody else can sign for another address.
    async payout(draft,creator,rows,onFunded){
      const groups=new Map<bigint,string[]>();
      for(const {to,amount} of rows)groups.set(amount,[...groups.get(amount)??[],to]);
      const secret=await secretOf(creator);
      const drops:{draft:Draft;to:string[];key:Keypair}[]=[];
      for(const [amount,to] of groups){
        const full={...draft,amount,slots:to.length};
        drops.push({draft:full,to,key:await newKey(secret,creator,full)});
      }
      const size=batch?perApproval:1;
      let funded=0;
      for(let from=0;from<drops.length;from+=size){
        const group=drops.slice(from,from+size),[first]=group;
        const {value,hash}=await (group.length===1?signed(creator,"create",createArgs(creator,first.draft,first.key)):
          signed(creator,"create",batchArgs(creator,vault,group.map(d=>[d.draft,d.key])),batch)).catch(e=>{
          if(e.code!=="cancelled"||!funded)throw e;
          throw Error("You cancelled this wallet request. The "+(funded===1?"payment":funded+" payments")+" funded before it "+(funded===1?"is":"are")+" not affected.");
        });
        const ids=(Array.isArray(value)?value:[value]) as bigint[];
        if(ids.length!==group.length||ids.some(id=>typeof id!=="bigint"))throw Error("The payments were funded, but Stellar’s reply was incomplete. Open your dashboard to get their links.");
        const payments=group.flatMap(({draft:{amount,note},to,key},i)=>{
          funded+=to.length;
          remember(vault,ids[i],{note,to});
          return to.map((to):Payment=>({to,amount,id:ids[i],hash,url:claimUrl(ids[i],boundFragment(vault,ids[i],to,key,note))}));
        });
        onFunded(payments,!!secret);
      }
    },
    async links(owner,drops){
      const secret=await secretOf(owner);
      if(!secret)throw Error("This "+(owner.startsWith("C")?"browser":"wallet")+" can’t make links again. The links you saved still work.");
      return (await Promise.all(drops.map(async({drop:{id,terms},note,to})=>{
        const key=await linkKey(secret,vault,owner,terms);
        if(!terms.link_key||!key.rawPublicKey().every((b:number,i:number)=>b===terms.link_key![i]))
          throw Error("This drop’s link was made in a way that can’t be repeated, so it can’t be shown again. The link you saved still works.");
        return to?to.map(to=>({to,amount:terms.per_slot,id,url:claimUrl(id,boundFragment(vault,id,to,key,note))})):
          [{to:"",amount:terms.per_slot,id,url:claimUrl(id,openFragment(key,note))}];
      }))).flat();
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
    async claim(d,link,account,selfPaid){
      if(link.bound&&link.bound.to!==account)throw Error("This payment is reserved for "+link.bound.to+". You are signed in as "+account+".");
      const args=claimArgs(vault,d.id,account,link.bound?.signature??(link.seed?Keypair.fromSecret(link.seed):undefined));
      const landed=async()=>(await claims(account)).find(c=>c.id===d.id)?.hash;
      if(account.startsWith("C"))return (await sponsored(vault,"claim",args,landed)).hash;
      if(selfPaid)return (await signed(account,"claim",args)).hash;
      // Channels refuses claims that expire more than a minute from now, and approving one can take longer
      // than that. No expiry is safe here: the claim only pays its signer, and works once.
      return (await relayed({xdr:(await signature(account,vault,"claim",args,0)).toXdr()},landed)).hash;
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
