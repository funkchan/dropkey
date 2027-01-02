"use client";

import { useState } from "react";
import { display, quote } from "../money";

import {AssetPicker, DropCard, Header, Icon, Perks, Payer, Problem, Share, Submit, useAction, usePayer, type Funded} from "../lib/ui";
import {Payouts} from "./payouts";
import {config} from "../lib/config";
import {timeLeft} from "../lib/format";

const kinds = [
  { name:"Cash Link", icon:"cash-envelope", days:7, slots:"1", field:"Personal note" },
  { name:"Payouts & Refunds", icon:"payout-slip", days:30, slots:"1", field:"Reference ID" },
  { name:"Giveaway / Drop", icon:"drop-gift", days:2, slots:"25", field:"Giveaway title" },
  { name:"Bounty / Reward", icon:"bounty-trophy", days:14, slots:"1", field:"Reward title" }
];

export default function Home() {
  const [index, select] = useState(0);
  const [locked,lock]=useState(false);
  return <main className="mx-auto max-w-5xl px-5 py-7">
    <Header/>
    <h1 className="text-4xl md:text-5xl font-bold tracking-tight my-9">Send money by link.<br/><span className="accent">Claimed in one tap.</span></h1>
    <section aria-label="Occasion" className="grid grid-cols-2 gap-3">
      {kinds.map((k,i)=><button className="occasion" data-kind={i} key={k.name} disabled={locked} aria-pressed={i===index} onClick={()=>select(i)}>
        <img width="36" alt="" src={`/brand/icons/${k.icon}.svg`}/>
        <div>{k.name}<small>{k.days} days · {i===0?"Single recipient":i===1?"Recipient list":i===2?"First come":"Private reward"}</small></div>
      </button>)}
    </section>
    {index===1?<Payouts days={kinds[1].days} lock={lock}/>:<Planner key={index} index={index} lock={lock}/>}
    <section aria-labelledby="how" className="mt-12">
      <h2 id="how">How it works</h2>
      <ol className="steps">
        <li className="panel"><h3>Fund a drop</h3><p>Choose an amount and approve it in your Stellar wallet. The money waits in escrow.</p></li>
        <li className="panel"><h3>Share the link</h3><p>Send the link or QR code in any chat. You can get it again from your dashboard.</p></li>
        <li className="panel"><h3>They claim it</h3><p>One tap with a passkey, no wallet and no fee. You can take back what nobody claims.</p></li>
      </ol>
    </section>
  </main>;
}

function Planner({index,lock}:{index:number; lock:(v:boolean)=>void}) {
  const kind=kinds[index];
  const [amount,setAmount]=useState("");
  const [left,leave]=useState(false);
  const [slots,setSlots]=useState(kind.slots);
  const [asset,setAsset]=useState(Object.keys(config.tokens)[0]||"XLM");
  const [note,setNote]=useState("");
  const [drop,setDrop]=useState<Funded>();
  const {busy,label,run,status,problem}=useAction();
  const {address,choose,payer}=usePayer();
  if(drop)return <Share drop={drop} again={{label:"Create another drop",act:()=>{setDrop(undefined);setAmount("");setNote("");}}}/>;
  const result=quote(amount,slots);
  // "0." is the start of an amount, so it only counts as a mistake once the field is left.
  const badAmount=!!amount&&!quote(amount,"1")&&(left||!/^0*\.?0*$/.test(amount));
  const badSlots=!quote("1",slots);
  return <section className="grid md:grid-cols-2 gap-5 mt-6">
    <div className="panel grid gap-4 content-start">
      <div className="flex gap-3">
        <label className="flex-1 min-w-0">Amount per recipient<input inputMode="decimal" placeholder="0.00" value={amount} aria-invalid={badAmount} aria-describedby={badAmount?"amount-problem":undefined}
          onBlur={()=>leave(true)} onChange={e=>{leave(false);setAmount(e.target.value);}}/></label>
        <AssetPicker value={asset} onChange={setAsset}/>
      </div>
      {badAmount&&<Problem id="amount-problem">Enter a positive amount with up to 7 decimals.</Problem>}
      {index!==0 && <label>Recipients<input inputMode="numeric" value={slots} aria-invalid={badSlots} aria-describedby={badSlots?"slots-problem":undefined} onChange={e=>setSlots(e.target.value)}/></label>}
      {badSlots&&<Problem id="slots-problem">Enter a whole number of recipients.</Problem>}
      <label>{kind.field}<input maxLength={80} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <output>Total · {result?display(result.total)+" "+asset:"—"}</output>
      <Payer address={address} disabled={busy} change={()=>run("wallet",async c=>{await choose(c);})}/>
      <Submit label={label} disabled={!result||!config.tokens[asset]||!config.vault}
        onClick={()=>run("wallet",async c=>{
          if(!result)return;
          lock(true);
          try {
            const receipt=await c.fund({occasion:index,asset:config.tokens[asset],amount:result.amount,slots:Number(result.slots),
              expires:BigInt(Math.floor(Date.now()/1000)+kind.days*86400)*1000n,note},await payer(c));
            setDrop({receipt,occasion:index,amount:result.amount,asset,note,days:kind.days});
          } finally {lock(false);}
        })}>Fund &amp; Create Drop</Submit>
      <small>Your wallet first asks you to sign for the link, once per visit. Then it asks you to pay.</small>
      <div className="sr-only">{status}</div>
      {problem}
    </div>
    <div className="preview">
      <small>RECIPIENT PREVIEW</small>
      <DropCard occasion={index} amount={result?display(result.amount):"—"} asset={asset} note={note} corner={timeLeft(kind.days*86400000)} left={result&&result.slots>1n?slots+" of "+slots+" left":undefined}>
        <Perks/>
        <div className="button primary" aria-hidden="true"><Icon name="passkey"/>Claim with Passkey</div>
      </DropCard>
      <small>{config.vault?"Your note travels in the private link. Only its hash goes on-chain.":"Testnet deployment not configured."}</small>
    </div>
  </section>;
}
