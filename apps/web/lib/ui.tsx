"use client";
import {useState,useEffect} from "react";
import type {Chain,Config,Receipt} from "./api";
import {config} from "./config";

let current:Promise<Chain>|undefined;
export function chain(){
  if(!config.vault)throw Error("Testnet deployment missing. Configure apps/web/.env.local and rebuild.");
  // A URL built at runtime keeps bundlers from trying to resolve this browser-only file.
  return current??=import(/* webpackIgnore: true */ new URL("/stellar.mjs",location.href).href)
    .then((module:{connect(config:Config):Chain})=>module.connect(config));
}

// Wallets reject with plain objects. Browsers describe a closed passkey prompt with a link to the spec.
function describe(e:unknown){
  const {name,message}=(e??{}) as {name?:string;message?:string};
  if(name==="NotAllowedError"||/timed out or was not allowed/.test(message??""))return "No passkey was used. Try again whenever you are ready.";
  return message||"Something went wrong. Try again.";
}

export function useAction(){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function run(fn:(c:Chain)=>Promise<void>){
    if(busy)return;
    setBusy(true);setError("");
    try{await fn(await chain());}
    catch(e){setError(describe(e));}
    finally{setBusy(false);}
  }
  return {run,busy,notice:<p role="status">{busy?"Waiting for confirmation…":error}</p>};
}

export function Header({dark=false}:{dark?:boolean}){
  return <header className="flex flex-wrap justify-between gap-4 items-center">
    <a href="/"><img width="140" src={`/brand/dropkey-lockup-${dark?"dark":"light"}.svg`} alt="Dropkey"/></a>
    <nav className="flex gap-4"><a href="/">Create</a><a href="/dashboard">Dashboard</a><a href="/vault">Your Claims</a></nav>
    <small>Stellar Testnet</small>
  </header>;
}

export function AssetPicker({value,onChange,disabled}:{value:string;onChange:(asset:string)=>void;disabled?:boolean}){
  return <label>Asset<select value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}>
    {["USDC","EURC","XLM"].map(x=><option disabled={!config.tokens[x]} key={x}>{x}</option>)}
  </select></label>;
}

export function Tx({hash}:{hash:string}){
  return <a href={"https://stellar.expert/explorer/testnet/tx/"+hash} target="_blank" rel="noreferrer">Stellar Expert ↗ {hash.slice(0,10)}…</a>;
}
export function Share({receipt}:{receipt:Receipt}){
  return <section className="panel grid gap-3 mt-6">
    <h2>Drop funded</h2>
    <Tx hash={receipt.hash}/>
    <p>Anyone with this private link can claim a slot. Save it before leaving.</p>
    <img width="220" src={receipt.qr} alt="Private claim QR code"/>
    <a href={receipt.url}>{receipt.url}</a>
    <button onClick={()=>navigator.clipboard.writeText(receipt.url)}>Copy private link</button>
  </section>;
}

export function useSponsor(){
  const [enabled,setEnabled]=useState<boolean|null>(null);
  useEffect(()=>{
    void fetch("/api/channels",{cache:"no-store"}).then(r=>r.json())
      .then(data=>setEnabled(data.enabled===true)).catch(()=>setEnabled(false));
  },[]);
  return enabled;
}
