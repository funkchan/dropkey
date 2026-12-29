"use client";
import {useCallback,useEffect,useState,type ReactNode} from "react";
import {usePathname} from "next/navigation";
import type {Chain,Config,Payment,Progress,Receipt} from "./api";
import {display} from "../money";
import {config} from "./config";
import {connected} from "./memory";
import {short,timeLeft} from "./format";

let listener:(progress:Progress)=>void=()=>{};
let current:Promise<Chain>|undefined;
export function chain(){
  if(!config.vault)throw Error("Testnet deployment missing. Configure apps/web/.env.local and rebuild.");
  // A URL built at runtime keeps bundlers from trying to resolve this browser-only file.
  return current??=import(/* webpackIgnore: true */ new URL("/stellar.mjs",location.href).href)
    .then((module:{connect(config:Config,report:(progress:Progress)=>void):Chain})=>module.connect(config,progress=>listener(progress)));
}

export type Failure={message:string;code?:string;hash?:string};
// Wallets reject with plain objects. Browsers describe a closed passkey prompt with a link to the spec.
export function describe(e:unknown):Failure{
  const {name,message,code,hash}=(e??{}) as {name?:string;message?:string;code?:unknown;hash?:string};
  if(name==="NotAllowedError"||/timed out or was not allowed/.test(message??""))return {message:"No passkey was used. Try again whenever you are ready."};
  if(/WebAuthn is not supported/.test(message??""))return {message:"This browser can’t use passkeys. Open this page in Safari or Chrome and try again."};
  if(/failed to fetch|load failed|networkerror/i.test(message??""))return {message:"Dropkey couldn’t reach Stellar. Check your connection and try again."};
  return {message:message||"Something went wrong. Reload the page and check before you try again.",hash,code:typeof code==="string"?code:undefined};
}

const waiting={passkey:"Confirm with Passkey…",links:"Sign in your wallet to make the link…",wallet:"Confirm in your wallet…",stellar:"Confirming on Stellar…",reading:"Reading Stellar…"};
export function useAction(){
  const [progress,setProgress]=useState<keyof typeof waiting>();
  const [error,setError]=useState<Failure>();
  const busy=!!progress;
  async function run(first:keyof typeof waiting,fn:(c:Chain)=>Promise<void>){
    if(busy)return;
    setProgress(first);setError(undefined);
    listener=setProgress;
    try{await fn(await chain());}
    catch(e){setError(describe(e));}
    finally{listener=()=>{};setProgress(undefined);}
  }
  const label=progress&&waiting[progress];
  return {run,busy,label,error,status:<p role="status">{label}</p>,problem:error&&<Problem>{error.message}{error.code==="unfunded"&&<> <a href="https://lab.stellar.org/account/fund?$=network$id=testnet" target="_blank" rel="noreferrer">Get test XLM ↗</a></>}{error.hash&&<> <Tx hash={error.hash}/></>}</Problem>};
}

export const Icon=({name}:{name:string})=><i className={"icon icon-"+name} aria-hidden="true"/>;
export const Problem=({children,id}:{children:ReactNode;id?:string})=><p role="alert" id={id} className="problem"><Icon name="alert"/><span>{children}</span></p>;

// The label stays in place underneath the progress text, so the button never changes size.
export function Submit({label,icon,children,...props}:{label?:string;icon?:string;children:ReactNode}&React.ComponentProps<"button">){
  return <button className="primary" {...props} disabled={props.disabled||!!label} aria-busy={!!label}>
    <span className="stack"><span className={label?"invisible":""}>{icon&&<Icon name={icon}/>}{children}</span>{label&&<span>{label}</span>}</span>
  </button>;
}

export function Header({dark=false}:{dark?:boolean}){
  const path=usePathname();
  return <header className="flex flex-wrap justify-between gap-4 items-center">
    <a href="/"><img width="140" src={`/brand/dropkey-lockup-${dark?"dark":"light"}.svg`} alt="Dropkey"/></a>
    <nav className="flex gap-4">{[["/","Create"],["/dashboard","Dashboard"],["/vault","Your Claims"]].map(([href,name])=>
      <a key={href} href={href} aria-current={path===href?"page":undefined}>{name}</a>)}</nav>
    <small className="pill">Stellar Testnet</small>
  </header>;
}

// Who funds a drop: the wallet this tab already uses, or the one picked now.
export function usePayer(){
  const [address,setAddress]=useState("");
  useEffect(()=>setAddress(connected()?.address??""),[]);
  const choose=async(c:Chain)=>{const chosen=await c.wallet();setAddress(chosen);return chosen;};
  return {address,choose,payer:(c:Chain)=>address||choose(c)};
}
export const Payer=({address,disabled,change}:{address:string;disabled:boolean;change:()=>void})=>address?<p className="flex flex-wrap items-center gap-2">
  <span>Paying from <code title={address}>{short(address)}</code></span><button type="button" className="quiet" disabled={disabled} onClick={change}>Use another wallet</button></p>:null;

export function AssetPicker({value,onChange,disabled}:{value:string;onChange:(asset:string)=>void;disabled?:boolean}){
  return <label>Asset<select value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}>
    {["USDC","EURC","XLM"].map(x=><option disabled={!config.tokens[x]} key={x}>{x}</option>)}
  </select></label>;
}

export function Copy({text,children,primary}:{text:string;children:string;primary?:boolean}){
  const [result,setResult]=useState("");
  useEffect(()=>{
    if(!result)return;
    const timer=setTimeout(()=>setResult(""),2500);
    return ()=>clearTimeout(timer);
  },[result]);
  const copy=async()=>{try{await navigator.clipboard.writeText(text);setResult("Copied");}catch{setResult("Copy failed");}};
  return <><button type="button" className={primary?"primary":""} onClick={copy}>
    <span className="stack"><span className={result?"invisible":""}>{children}</span>{result&&<span>{result==="Copied"&&<Icon name="check"/>}{result}</span>}</span>
  </button><span className="sr-only" aria-live="polite">{result}</span></>;
}

const explorer="https://stellar.expert/explorer/testnet/";
export function Address({value}:{value:string}){
  return <span className="address"><code title={value}>{short(value)}</code><Copy text={value}>Copy</Copy>
    <a href={explorer+(value.startsWith("C")?"contract/":"account/")+value} target="_blank" rel="noreferrer">Stellar Expert ↗</a></span>;
}
export function Tx({hash,button}:{hash:string;button?:boolean}){
  return <a className={button?"button":""} href={explorer+"tx/"+hash} target="_blank" rel="noreferrer">{button?"View on Stellar Expert ↗":"Stellar Expert ↗"}</a>;
}

export const occasions=[{name:"Cash Link",icon:"cash-envelope"},{name:"Payout",icon:"payout-slip"},{name:"Giveaway",icon:"drop-gift"},{name:"Bounty",icon:"bounty-trophy"}];
export function DropCard({occasion,amount,asset,corner,left,note,claimed,loading,children}:{occasion:number;amount:string;asset:string;
  corner:ReactNode;left?:string;note?:string;claimed?:boolean;loading?:boolean;children?:ReactNode}){
  const {name,icon}=occasions[occasion]??occasions[0];
  return <article data-kind={loading?"loading":occasion} className={claimed?"unseal":""} aria-busy={loading} aria-label={loading?"Loading the drop":undefined}>
    <div aria-hidden={loading||undefined}>
      <header><span className="pill"><Icon name={icon}/>{name}</span><span className="corner">{corner}</span></header>
      <div className="amount"><h2><span className="sum">{amount}</span> <span className="chip">{asset}</span>{claimed&&<span className="sr-only"> claimed</span>}</h2>{left&&<small>{left}</small>}</div>
      {note&&<p className="note">{note}</p>}
      {children}
    </div>
  </article>;
}
export const Perks=({wallet}:{wallet?:boolean})=><p className="perks">{!wallet&&<span className="pill">No wallet needed</span>}<span className="pill">No fee for you</span></p>;

export type Funded={receipt:Receipt;occasion:number;amount:bigint;asset:string;note:string;days:number};
const canShare=()=>typeof navigator!=="undefined"&&typeof navigator.share==="function";
export function PrivateLink({url,qr}:{url:string;qr:string}){
  return <>
    <figure className="qr"><img width="220" height="220" src={qr} alt="Private claim QR code"/></figure>
    <Copy primary text={url}>Copy private link</Copy>
    {canShare()&&<button type="button" onClick={()=>void navigator.share({url}).catch(()=>{})}>Share link…</button>}
  </>;
}
export function PaymentList({rows,asset,links}:{rows:{to:string;amount:bigint}[];asset:string;links:Omit<Payment,"hash">[]}){
  return <ul className="payments">{rows.map(row=>{
    const link=links.find(p=>p.to===row.to);
    return <li key={row.to}>
      <code title={row.to}>{short(row.to)}</code><span className="money">{display(row.amount)} {asset}</span>
      {link&&<Copy text={link.url}>Copy link</Copy>}
    </li>;
  })}</ul>;
}
export function Share({drop:{receipt,occasion,amount,asset,note,days},again}:{drop:Funded;again:{label:string;act:()=>void}}){
  return <section className="panel share">
    <div>
      <h2>Drop funded</h2>
      <DropCard occasion={occasion} amount={display(amount)} asset={asset} note={note} corner={timeLeft(days*86400000)}/>
    </div>
    <div className="grid gap-3 content-start">
      <p>Anyone with this link or QR code can claim. {receipt.recoverable?"You can get it again from your dashboard.":"Save it now: this wallet or passkey can’t make it again."}</p>
      <PrivateLink url={receipt.url} qr={receipt.qr}/>
      <div className="actions">
        <a className="button" href={receipt.qr} download="dropkey-qr.png">Download QR</a>
        <a className="button" href={receipt.url} target="_blank" rel="noreferrer">Open claim page</a>
        <a className="button" href="/dashboard" target={receipt.recoverable?undefined:"_blank"} rel="noreferrer">View in Dashboard</a>
        <Tx button hash={receipt.hash}/>
      </div>
      <button type="button" className="quiet" onClick={again.act}>{again.label}</button>
    </div>
  </section>;
}

export function useSponsor():[boolean|null,()=>void]{
  const [enabled,setEnabled]=useState<boolean|null>(null);
  const check=useCallback(()=>{
    setEnabled(null);
    void fetch("/api/channels",{cache:"no-store"}).then(r=>r.json())
      .then(data=>setEnabled(data.enabled===true)).catch(()=>setEnabled(false));
  },[]);
  useEffect(check,[check]);
  return [enabled,check];
}
export const Paused=({what,retry}:{what:string;retry:()=>void})=><div className="grid gap-3"><p>{what} are paused for a moment.</p><button type="button" onClick={retry}>Try again</button></div>;
