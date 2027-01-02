import { StellarWalletsKit as wallets } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { SmartAccountKit, IndexedDBStorage } from "smart-account-kit";
import QRCode from "qrcode";
import { Buffer } from "buffer";
import type { Account, Chain, Config, Draft, DropState, Payment, Progress } from "../apps/web/lib/api.ts";
import {isNotice,notice} from "../apps/web/lib/failure.ts";
import {newChallenge} from "../apps/web/lib/relay-limit.ts";
import {connected,keepWallet,remember} from "../apps/web/lib/memory.ts";
import {perApproval} from "../apps/web/payouts.ts";
import {appOrigin} from "../apps/web/lib/origin.ts";
import {openAccount,resume,unfinished} from "./account.ts";
import {distinctKeys,linkKey,linkMessage,messageOrigin,messageSecret,passkeyInput,versionsOf} from "./keys.ts";
import {boundFragment,openFragment,openLink} from "./links.ts";
import {operable,theme,walletIcon} from "./wallets.ts";
import { Keypair, TransactionBuilder, addr, batchArgs, claimArgs, claimsOf, confirmed, createArgs, draftTerms, empty,
  i128, latest, linkVersion, network, patient, prepared, read, server, simulate, since, submit, u32, u64, url, usedKeys, xdr, type Terms } from "./chain.ts";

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
// Wallets describe a refusal in their own words, which are never shown. SEP-43 wallets also use code -4.
async function approval<T>(request:Promise<T>):Promise<T>{
  try{return await request;}
  catch(e){
    const {code,message}=(e??{}) as {code?:number;message?:string};
    throw code===-4||/reject|declin|cancel|denied|closed/i.test(message??"")?
      notice("You cancelled the wallet request. Nothing was sent.",{code:"cancelled"}):
      notice("Your wallet couldn’t do this, so nothing was sent. Check that it is unlocked and set to Testnet, then try again.",{code:"wallet"});
  }
}
// The smart account checks one context rule per authorized call. Rule 0 is its default passkey rule.
// A re-drop authorizes create plus the nested token transfer, so it needs two.
const calls=(node:xdr.SorobanAuthorizedInvocation):number=>node.subInvocations.reduce((n,child)=>n+calls(child),1);
// `report` says who the user is waiting for: their passkey, their wallet or Stellar.
export function connect(config:Config,report:(progress:Progress)=>void=()=>{}):Chain {
  const {vault,batch,tokens,wasm,verifier}=config;
  let kit:SmartAccountKit|undefined;
  const origin=appOrigin(config.appUrl,location.href);
  const relay=origin+"/api/channels",walletRelay=origin+"/api/claims";
  const storage=new IndexedDBStorage();
  // A new account emits events when it is created, which gives its creation transaction.
  async function birth(contract:string){
    const startLedger=since((await latest()).sequence);
    const {events}=await patient(()=>server.getEvents({startLedger,limit:1,filters:[{type:"contract",contractIds:[contract]}]}));
    return events[0]&&{hash:events[0].txHash,ledger:events[0].ledger};
  }
  const ask=async<T>(prompt:Promise<T>)=>{const answer=await prompt;report("stellar");return answer;};
  // The secrets link keys are made from, by account and version. They last as long as the page and are never stored.
  const secrets=new Map<string,Uint8Array>();
  // A passkey can produce the same secret each time through the browser's PRF extension.
  const prf=(version:number)=>({prf:{eval:{first:passkeyInput(vault,version)}}}) as AuthenticationExtensionsClientInputs;
  type Assertion=Parameters<typeof startAuthentication>[0];
  async function assertion(options:Assertion,version?:number){
    report("passkey");
    const answer=await ask(startAuthentication(version?{...options,optionsJSON:{...options.optionsJSON,extensions:{...options.optionsJSON.extensions,...prf(version)}}}:options));
    const results=answer.clientExtensionResults as {prf?:{results?:{first?:ArrayBuffer}}};
    const first=results.prf?.results?.first;
    delete results.prf;
    return {answer,secret:first&&new Uint8Array(first)};
  }
  const post=(url:string,body:object,signal?:AbortSignal)=>
    fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal}).catch(()=>undefined);
  // One passkey prompt proves the passkey to Handavi's server, to the passkey library, and gives the link
  // secret. The server only has to answer when this browser has not opened the account before.
  async function signIn(kit:SmartAccountKit){
    const reply=await post(origin+"/api/lookup/challenge",{},AbortSignal.timeout(5000));
    // Without the server's challenge, accounts this browser already knows still open.
    const challenge:string=reply?.ok?(await reply.json()).challenge:newChallenge();
    const {answer:response,secret}=await assertion({optionsJSON:{challenge,rpId:new URL(origin).hostname,userVerification:"required",timeout:60000}},linkVersion);
    const library=kit as unknown as {indexer:unknown;connectWithCredentials(credential:string,contract:undefined,proof:object):Promise<{contractId:string}>};
    library.indexer={async lookupWalletCandidates(){
      const found=await post(origin+"/api/lookup/account",{challenge,response});
      if(!found?.ok&&found?.status!==404)throw notice(found?.status===429?"Too many people are signing in right now. Try again in a minute.":
        "Handavi couldn’t look up your account just now. Try again in a minute.");
      const account:Account|undefined=found.ok?await found.json():undefined;
      // How an account was created never changes, so the answer is current at every ledger.
      return {schema:2,complete:true,indexedThroughLedger:Number.MAX_SAFE_INTEGER,candidates:account?[{contractId:account.contract,
        birthWasmHash:wasm,currentWasmHash:wasm,creationTransactionHash:account.hash,creationLedger:account.ledger,derivedAddress:true,collision:false}]:[]};
    }};
    try{
      const {contractId}=await library.connectWithCredentials(response.id,undefined,{response,challenge});
      if(secret)secrets.set(contractId+linkVersion,secret);
      return contractId;
    }finally{library.indexer=null;}
  }
  async function passkeySecret(version:number){
    const able=await (PublicKeyCredential as unknown as {getClientCapabilities?():Promise<Record<string,boolean>>}).getClientCapabilities?.();
    if(!kit?.credentialId||!able?.["extension:prf"])return;
    return (await assertion({optionsJSON:{challenge:newChallenge(),rpId:new URL(origin).hostname,userVerification:"required",
      allowCredentials:[{id:kit.credentialId,type:"public-key"}]}},version)).secret;
  }
  async function walletSecret(owner:string,version:number){
    report("links");prepare();
    const message=linkMessage(messageOrigin(origin),vault,version);
    try{return messageSecret(owner,message,(await approval(wallets.signMessage(message,{networkPassphrase:network,address:owner}))).signedMessage);}
    catch(e){
      if((e as {code?:unknown}).code==="cancelled")throw e;
      // Some wallets cannot sign messages. Their links work, but cannot be made again.
    }
  }
  async function secretOf(owner:string,version=linkVersion){
    const secret=secrets.get(owner+version)??await (owner.startsWith("C")?passkeySecret(version):walletSecret(owner,version));
    if(secret)secrets.set(owner+version,secret);
    return secret;
  }
  const newKeys=async<T extends Draft>(secret:Uint8Array|undefined,owner:string,drafts:T[])=>
    distinctKeys(drafts,async draft=>secret?linkKey(secret,vault,owner,draftTerms(draft)):Keypair.random(),await usedKeys(vault));
  async function keyAgain(owner:string,terms:Terms&{link_key?:Uint8Array}){
    for(const version of versionsOf(terms)){
      const secret=await secretOf(owner,version);
      if(!secret)throw notice("This "+(owner.startsWith("C")?"browser":"wallet")+" can’t make links again. The links you saved still work.");
      const key=await linkKey(secret,vault,owner,terms,version);
      if(terms.link_key&&key.rawPublicKey().every((b:number,i:number)=>b===terms.link_key![i]))return key;
    }
    throw notice("This drop’s link was made in a way that can’t be repeated, so it can’t be shown again. The link you saved still works.");
  }
  const claimUrl=(id:bigint,fragment:string)=>origin+"/claim/"+id+"#"+fragment;
  async function signature(owner:string,target:string,method:string,args:xdr.ScVal[],until?:number){
    const tx=await prepared(owner,target,method,args,until);
    report(until?"quick":"wallet");prepare();
    const {signedTxXdr}=await approval(wallets.signTransaction(tx.toXdr(),{networkPassphrase:network,address:owner}));
    report("stellar");
    const signed=TransactionBuilder.fromXdr(signedTxXdr,network);
    if(!signed.hash().every((byte:number,i:number)=>byte===tx.hash()[i]))throw notice("Your wallet changed the transaction, so nothing was sent. Try again, or use another wallet.");
    return signed;
  }
  const signed=async(owner:string,method:string,args:xdr.ScVal[],target=vault)=>submit(await signature(owner,target,method,args));
  const claims=(account:string)=>claimsOf(vault,account);
  // `landed` finds the transaction when it succeeded but the sponsor's reply was lost.
  async function sponsored(target:string,method:string,args:xdr.ScVal[],landed?:()=>Promise<string|undefined>){
    if(!kit)throw notice("Connect a passkey first.");
    const {func,result}=await simulate(target,method,args);
    if(result.auth.length!==1)throw notice("Stellar asked for an approval Handavi doesn’t know, so nothing was sent.");
    const auth=await kit.signAuthEntry(result.auth[0].toXdr("base64"),{
      contextRuleIds:Array(calls(result.auth[0].rootInvocation)).fill(0), expiration:(await latest()).sequence+100
    });
    return relayed({func:func.toXdr("base64"),auth:[auth]},landed);
  }
  async function relayed(body:object,landed?:()=>Promise<string|undefined>,url=relay){
    const res=await post(url,body);
    if(res?.ok)return confirmed((await res.json()).hash);
    const found=res?.status===429?undefined:await landed?.();
    if(found)return confirmed(found);
    throw notice(res?.status===410?"That took longer than a minute, so nothing was sent. Claim again and approve it right away.":
      res?.status===429?"Many people are claiming right now, so the fee sponsor is busy. Nothing was sent. Try again in a minute.":
      // A lost reply can hide a success. A claim is checked above and works once, but other calls could pay twice.
      landed?"The fee sponsor didn’t accept this, so nothing was sent. Try again in a minute.":
      "The fee sponsor didn’t confirm this. Refresh to see if it went through before you try again.",{code:"sponsor"});
  }
  async function get(id:bigint){
    const d=await read(vault,"get",u64(id)) as Omit<DropState,"id">|undefined;
    if(!d)throw notice("This link doesn’t point to a drop.",{code:"missing"});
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
      if(!wasm||!verifier)throw notice("Passkey contracts are not configured.");
      if(location.origin!==origin)throw notice("Passkeys only work on "+origin+". Open Handavi there.");
      kit??=new SmartAccountKit({rpcUrl:url,rpId:new URL(origin).hostname,allowedOrigins:[origin],networkPassphrase:network,accountWasmHash:wasm,
        webauthnVerifierAddress:verifier,storage,relayerUrl:relay,
        webAuthn:{
          // Many passkeys only produce link secrets later if they were created with the extension.
          startRegistration:options=>{report("passkey");return ask(startRegistration({...options,
            optionsJSON:{...options.optionsJSON,extensions:{...options.optionsJSON.extensions,prf:{}} as AuthenticationExtensionsClientInputs}}));},
          startAuthentication:async options=>(await assertion(options)).answer
        },
        // The passkey library's own lookup service is not used. See signIn.
        indexerUrl:false});
      const session=mode==="switch"?null:await kit.connectWallet();
      if(session)return session.contractId;
      if(mode==="connect"||mode==="switch"){
        try{return await signIn(kit);}
        catch(e){
          if(isNotice(e))throw e;
          const absent=/not found on-chain/.test(String(e));
          // The chosen passkey belongs to an account whose setup never finished.
          const pending=absent&&await unfinished(kit);
          if(pending)return resume(kit,storage,pending,birth);
          if(absent)throw notice("This passkey has no Handavi account yet. Claim a drop to create one, or choose another passkey.");
          throw e;
        }
      }
      if(mode!=="new")throw notice("No account is open on this device. Sign in with your passkey.");
      return openAccount(kit,storage,birth);
    },
    async fund(draft,creator){
      const secret=await secretOf(creator),[made]=await newKeys(secret,creator,[draft]),{key}=made;
      const args=createArgs(creator,made.draft,key);
      const receipt=creator.startsWith("C")?await sponsored(vault,"create",args):await signed(creator,"create",args);
      if(typeof receipt.value!=="bigint")throw notice("The drop was funded, but Stellar’s reply was incomplete. Open your dashboard to get its link.");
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
      const drops=await newKeys(secret,creator,[...groups].map(([amount,to])=>({...draft,amount,slots:to.length,to})));
      const size=batch?perApproval:1;
      let funded=0;
      for(let from=0;from<drops.length;from+=size){
        const group=drops.slice(from,from+size),[first]=group;
        const {value,hash}=await (group.length===1?signed(creator,"create",createArgs(creator,first.draft,first.key)):
          signed(creator,"create",batchArgs(creator,vault,group.map(d=>[d.draft,d.key])),batch)).catch(e=>{
          if(e.code!=="cancelled"||!funded)throw e;
          throw notice("You cancelled this wallet request. The "+(funded===1?"payment":funded+" payments")+" funded before it "+(funded===1?"is":"are")+" not affected.");
        });
        const ids=(Array.isArray(value)?value:[value]) as bigint[];
        if(ids.length!==group.length||ids.some(id=>typeof id!=="bigint"))throw notice("The payments were funded, but Stellar’s reply was incomplete. Open your dashboard to get their links.");
        const payments=group.flatMap(({draft:{amount,note,to},key},i)=>{
          funded+=to.length;
          remember(vault,ids[i],{note,to});
          return to.map((to):Payment=>({to,amount,id:ids[i],hash,url:claimUrl(ids[i],boundFragment(vault,ids[i],to,key,note))}));
        });
        onFunded(payments,!!secret);
      }
    },
    async links(owner,drops){
      const made:Omit<Payment,"hash">[]=[];
      // One at a time, so the wallet or passkey is asked once for all of them.
      for(const {drop:{id,terms},note,to} of drops){
        const key=await keyAgain(owner,terms),amount=terms.per_slot;
        if(to)made.push(...to.map(to=>({to,amount,id,url:claimUrl(id,boundFragment(vault,id,to,key,note))})));
        else made.push({to:"",amount,id,url:claimUrl(id,openFragment(key,note))});
      }
      return made;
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
      if(link.bound&&link.bound.to!==account)throw notice("This payment is reserved for "+link.bound.to+". You are signed in as "+account+".");
      const args=claimArgs(vault,d.id,account,link.bound?.signature??(link.seed?Keypair.fromSecret(link.seed):undefined));
      const landed=async()=>(await claims(account)).find(c=>c.id===d.id)?.hash;
      if(account.startsWith("C"))return (await sponsored(vault,"claim",args,landed)).hash;
      if(selfPaid)return (await signed(account,"claim",args)).hash;
      // The relay takes only claims that expire within a minute. Stellar's clock is used, as this one may be wrong.
      const until=Number((await latest()).closeTime)+58;
      return (await relayed({xdr:(await signature(account,vault,"claim",args,until)).toXdr()},landed,walletRelay)).hash;
    },
    async balances(account){
      return Promise.all(Object.entries(tokens).map(async([name,asset]):Promise<[string,bigint]>=>{
        const amount=await read(asset,"balance",addr(account));
        if(typeof amount!=="bigint")throw Error("Invalid balance");
        return [name,amount];
      }));
    },
    activity:async account=>(await claims(account)).slice(0,20),
    async send(account,asset,to,amount){
      try{addr(to);}catch{throw notice("That is not a valid Stellar address.");}
      return (await sponsored(asset,"transfer",[addr(account),addr(to),i128(amount)])).hash;
    }
  };
}
