"use client";

import { useState } from "react";
import { display, quote } from "../money";

const kinds = [
  { name:"Cash Link", icon:"cash-envelope", days:7, slots:"1", yield:false, pq:false, field:"Personal note" },
  { name:"Payouts & Refunds", icon:"payout-slip", days:30, slots:"10", yield:true, pq:true, field:"Reference ID" },
  { name:"Giveaway / Drop", icon:"drop-gift", days:2, slots:"25", yield:true, pq:false, field:"Giveaway title" },
  { name:"Bounty / Reward", icon:"bounty-trophy", days:14, slots:"1", yield:true, pq:true, field:"Reward title" }
];

export default function Home() {
  const [index, select] = useState(0);
  return <main className="mx-auto max-w-5xl px-5 py-7">
    <header className="flex justify-between items-center">
      <img width="144" src="/brand/dropkey-lockup-light.svg" alt="Dropkey"/>
      <small>LOCAL PREVIEW</small>
    </header>
    <h1 className="text-4xl md:text-5xl font-bold tracking-tight my-9">Send money by link.<br/><span>Claimed in one tap.</span></h1>
    <section aria-label="Occasion" className="grid grid-cols-2 gap-3">
      {kinds.map((k,i)=><button key={k.name} aria-pressed={i===index} onClick={()=>select(i)}>
        <img width="36" alt="" src={`/brand/icons/${k.icon}.svg`}/>
        <div>{k.name}<small>{k.days} days · {i===0?"Single recipient":i===1?"Batch":i===2?"First come":"Code optional"}</small></div>
      </button>)}
    </section>
    <Planner key={index} index={index}/>
  </main>;
}

function Planner({index}:{index:number}) {
  const kind=kinds[index];
  const [amount,setAmount]=useState("");
  const [slots,setSlots]=useState(kind.slots);
  const [asset,setAsset]=useState("USDC");
  const [note,setNote]=useState("");
  const [blend,setBlend]=useState(kind.yield);
  const [pq,setPq]=useState(kind.pq);
  const result=quote(amount,slots);
  return <section className="grid md:grid-cols-2 gap-5 mt-6">
    <div className="panel grid gap-4">
      <div className="flex gap-3">
        <label className="flex-1 min-w-0">Amount per recipient<input inputMode="decimal" placeholder="0.00" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        <label>Asset<select value={asset} onChange={e=>setAsset(e.target.value)}>{["USDC","EURC","XLM"].map(x=><option key={x}>{x}</option>)}</select></label>
      </div>
      {index!==0 && <label>Recipients<input inputMode="numeric" value={slots} onChange={e=>setSlots(e.target.value)}/></label>}
      <label>{kind.field}<input maxLength={80} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <label><input type="checkbox" checked={blend} onChange={()=>setBlend(!blend)}/> Blend v2.1 yield</label>
      <label><input type="checkbox" checked={pq} onChange={()=>setPq(!pq)}/> ML-DSA-65 clawback lock</label>
      <output>{result ? "Total · "+display(result.total)+" "+asset : "Enter a positive amount (up to 7 decimals) and a valid recipient count."}</output>
    </div>
    <div className="text-center self-center">
      <small>RECIPIENT PREVIEW</small>
      <article data-kind={index}>
        <strong>{kind.name}</strong>
        <h2>{result?display(result.amount):"—"} {asset}</h2>
        <p>{note}</p>
        <p>{kind.days} days{blend?" · Yield requested":""}{pq?" · PQ lock requested":""}</p>
      </article>
      <small>Planning only. Funding and claims are unavailable.</small>
    </div>
  </section>;
}
