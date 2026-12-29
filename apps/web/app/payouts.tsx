"use client";
import {useState} from "react";
import {display} from "../money";
import {parsePayouts} from "../payouts";
import {AssetPicker,Tx,useAction} from "../lib/ui";
import {config} from "../lib/config";
import type {Payment} from "../lib/api";

const short=(address:string)=>address.slice(0,6)+"…"+address.slice(-6);
const plural=(n:number,word:string)=>n+" "+word+(n===1?"":"s");

function download(payments:Payment[],asset:string){
  const csv=["address,amount,asset,drop,link",...payments.map(p=>[p.to,display(p.amount).replace(/,/g,""),asset,p.id,p.url].join(","))].join("\n");
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([csv+"\n"],{type:"text/csv"}));
  link.download="dropkey-payout-links.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

export function Payouts({days,lock}:{days:number;lock:(v:boolean)=>void}){
  const [text,setText]=useState("");
  const [asset,setAsset]=useState(Object.keys(config.tokens)[0]||"XLM");
  const [note,setNote]=useState("");
  const [paid,setPaid]=useState<Payment[]>([]);
  const {busy,run,notice}=useAction();
  const {rows,problems,total,approvals}=parsePayouts(text);
  const remaining=rows.filter(row=>!paid.some(p=>p.to===row.to));
  const started=paid.length>0,done=started&&!remaining.length;

  function fund(){
    void run(async c=>{
      lock(true);
      try{
        await c.payout({occasion:1,asset:config.tokens[asset],note,expires:BigInt(Math.floor(Date.now()/1000)+days*86400)*1000n},
          remaining,added=>setPaid(all=>[...all,...added]));
      }finally{lock(false);}
    });
  }
  return <section className="grid md:grid-cols-2 gap-5 mt-6">
    <div className="panel grid gap-4 content-start min-w-0">
      <label>Recipients, one per line: address, amount
        <textarea rows={8} spellCheck={false} disabled={busy||started} placeholder={"GABC…, 25\nCDEF…, 40.5"} value={text} onChange={e=>setText(e.target.value)}/>
      </label>
      <label>Or upload a CSV<input type="file" accept=".csv,.txt,text/csv,text/plain" disabled={busy||started} onChange={async e=>{
        const file=e.target.files?.[0];
        if(file)setText(await file.text());
      }}/></label>
      <AssetPicker value={asset} onChange={setAsset} disabled={busy||started}/>
      <label>Reference ID<input maxLength={80} disabled={busy||started} value={note} onChange={e=>setNote(e.target.value)}/></label>
      {problems.length>0&&<ul role="alert">{problems.slice(0,5).map(p=><li key={p}>{p}</li>)}{problems.length>5&&<li>And {problems.length-5} more.</li>}</ul>}
      {!done&&<button className="primary" disabled={busy||!remaining.length||problems.length>0||!config.vault} onClick={fund}>
        {started?"Fund the remaining "+remaining.length:"Fund "+plural(rows.length,"payment")}</button>}
      {notice}
    </div>
    <div className="panel grid gap-3 content-start min-w-0">
      <h3>{done?"Payouts funded":started?paid.length+" of "+rows.length+" funded":"Preview"}</h3>
      {!rows.length?<p>Add recipients to see who gets what before you fund.</p>:<>
        <output>Total · {display(total)} {asset}</output>
        <p>{plural(rows.length,"recipient")} · {days} days to claim · {plural(approvals,"wallet approval")}, one per distinct amount</p>
        <ul className="payments">{rows.map(row=>{
          const payment=paid.find(p=>p.to===row.to);
          return <li key={row.to}>
            <code title={row.to}>{short(row.to)}</code><span>{display(row.amount)} {asset}</span>
            {payment&&<button onClick={()=>navigator.clipboard.writeText(payment.url)}>Copy link</button>}
          </li>;
        })}</ul>
        {started?<>
          <p>Each link only pays the address beside it. Save them before leaving, because Dropkey cannot show them again.</p>
          <button onClick={()=>download(paid,asset)}>Download all links (CSV)</button>
          {[...new Set(paid.map(p=>p.hash))].map(hash=><Tx key={hash} hash={hash}/>)}
        </>:<p>Each person gets a link that only pays their address. You can take back unclaimed funds after the links expire.</p>}
      </>}
    </div>
  </section>;
}
