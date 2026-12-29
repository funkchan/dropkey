"use client";

import { useState } from "react";
import { display, quote } from "../money";

import {Header, Share, useAction} from "../lib/ui";
import {config} from "../lib/config";
import type {Receipt} from "../lib/api";

const kinds = [
  { name:"Cash Link", icon:"cash-envelope", days:7, slots:"1", field:"Personal note" },
  { name:"Payouts & Refunds", icon:"payout-slip", days:30, slots:"10", field:"Reference ID" },
  { name:"Giveaway / Drop", icon:"drop-gift", days:2, slots:"25", field:"Giveaway title" },
  { name:"Bounty / Reward", icon:"bounty-trophy", days:14, slots:"1", field:"Reward title" }
];

export default function Home() {
  const [index, select] = useState(0);
  const [locked,lock]=useState(false);
  return <main className="mx-auto max-w-5xl px-5 py-7">
    <Header/>
    <h1 className="text-4xl md:text-5xl font-bold tracking-tight my-9">Send money by link.<br/><span>Claimed in one tap.</span></h1>
    <section aria-label="Occasion" className="grid grid-cols-2 gap-3">
      {kinds.map((k,i)=><button key={k.name} disabled={locked} aria-pressed={i===index} onClick={()=>select(i)}>
        <img width="36" alt="" src={`/brand/icons/${k.icon}.svg`}/>
        <div>{k.name}<small>{k.days} days · {i===0?"Single recipient":i===1?"Batch":i===2?"First come":"Private reward"}</small></div>
      </button>)}
    </section>
    <Planner key={index} index={index} lock={lock}/>
  </main>;
}

function Planner({index,lock}:{index:number; lock:(v:boolean)=>void}) {
  const kind=kinds[index];
  const [amount,setAmount]=useState("");
  const [slots,setSlots]=useState(kind.slots);
  const [asset,setAsset]=useState(Object.keys(config.tokens)[0]||"XLM");
  const [note,setNote]=useState("");
  const [receipt,setReceipt]=useState<Receipt>();
  const {busy,run,notice}=useAction();
  if(receipt)return <Share receipt={receipt}/>;
  const result=quote(amount,slots);
  return <section className="grid md:grid-cols-2 gap-5 mt-6">
    <div className="panel grid gap-4">
      <div className="flex gap-3">
        <label className="flex-1 min-w-0">Amount per recipient<input inputMode="decimal" placeholder="0.00" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        <label>Asset<select value={asset} onChange={e=>setAsset(e.target.value)}>{["USDC","EURC","XLM"].map(x=><option disabled={!config.tokens[x]} key={x}>{x}</option>)}</select></label>
      </div>
      {index!==0 && <label>Recipients<input inputMode="numeric" value={slots} onChange={e=>setSlots(e.target.value)}/></label>}
      <label>{kind.field}<input maxLength={80} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <label><input type="checkbox" disabled/> Blend v2.1 yield · Phase 3</label>
      <label><input type="checkbox" disabled/> ML-DSA-65 clawback lock · Phase 3</label>
      <output>{result ? "Total · "+display(result.total)+" "+asset : "Enter a positive amount (up to 7 decimals) and a valid recipient count."}</output>
      <button className="primary" disabled={!result||busy||!config.tokens[asset]||!config.vault}
        onClick={()=>run(async c=>{
          if(!result)return;
          lock(true);
          try {setReceipt(await c.fund({occasion:index,asset:config.tokens[asset],amount:result.amount,slots:Number(result.slots),
            expires:BigInt(Math.floor(Date.now()/1000)+kind.days*86400)*1000n,note}));} finally {lock(false);}
        })}>Fund &amp; Create Drop</button>
      {notice}
    </div>
    <div className="text-center self-center">
      <small>RECIPIENT PREVIEW</small>
      <article data-kind={index}>
        <strong>{kind.name}</strong>
        <h2>{result?display(result.amount):"—"} {asset}</h2>
        <p>{note}</p>
        <p>{kind.days} days · Private link</p>
      </article>
      <small>{config.vault?"Your note travels in the private link. Only its hash goes on-chain.":"Testnet deployment not configured."}</small>
    </div>
  </section>;
}
