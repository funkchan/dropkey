"use client";
import {useState} from "react";
import {display} from "../money";
import {parsePayouts,perApproval} from "../payouts";
import {AssetPicker,Payer,PaymentList,Submit,Tx,useAction,usePayer} from "../lib/ui";
import {download} from "../lib/csv";
import {plural} from "../lib/format";
import {config} from "../lib/config";
import type {Payment} from "../lib/api";

export function Payouts({days,lock}:{days:number;lock:(v:boolean)=>void}){
  const [text,setText]=useState("");
  const [asset,setAsset]=useState(Object.keys(config.tokens)[0]||"XLM");
  const [note,setNote]=useState("");
  const [paid,setPaid]=useState<Payment[]>([]);
  const [recoverable,setRecoverable]=useState(true);
  const {busy,label,run,status,problem}=useAction();
  const {address,choose,payer}=usePayer();
  const {rows,problems,total,approvals}=parsePayouts(text,config.batch?perApproval:1);
  const remaining=rows.filter(row=>!paid.some(p=>p.to===row.to));
  const started=paid.length>0,done=started&&!remaining.length;

  function fund(){
    void run("wallet",async c=>{
      lock(true);
      try{
        await c.payout({occasion:1,asset:config.tokens[asset],note,expires:BigInt(Math.floor(Date.now()/1000)+days*86400)*1000n},
          await payer(c),remaining,(added,again)=>{setPaid(all=>[...all,...added]);setRecoverable(again);});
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
      {problems.length>0&&<ul role="alert" className="problem-list">{problems.slice(0,5).map(p=><li key={p}>{p}</li>)}{problems.length>5&&<li>And {problems.length-5} more.</li>}</ul>}
      {!done&&<Payer address={address} disabled={busy} change={()=>run("wallet",async c=>{await choose(c);})}/>}
      {!done&&<Submit label={label} disabled={!remaining.length||problems.length>0||!config.vault} onClick={fund}>
        {started?"Fund the remaining "+remaining.length:"Fund "+plural(rows.length,"payment")}</Submit>}
      <div className="sr-only">{status}</div>
      {problem}
    </div>
    <div className="panel grid gap-3 content-start min-w-0">
      <h3>{done?"Payouts funded":started?paid.length+" of "+rows.length+" funded":"Preview"}</h3>
      {!rows.length?<p>Add recipients to see who gets what before you fund.</p>:<>
        <output>Total · {display(total)} {asset}</output>
        <p>{plural(rows.length,"recipient")} · {days} days to claim · {approvals+1} wallet approvals</p>
        {!done&&<p>First you sign to make the links, then you approve {approvals===1?"one payment for the whole list":approvals+" payments, with up to "+(config.batch?perApproval:1)+" different amounts in each"}.</p>}
        <PaymentList rows={rows} asset={asset} links={paid}/>
        {started?<>
          <p>Each link only pays the address beside it, so send each person their own. {recoverable?"You can get these links again from your dashboard.":"Download them now: this wallet can’t make them again."}</p>
          <button className={done?"primary":""} onClick={()=>download(paid,asset)}>Download all links (CSV)</button>
          {done&&<div className="actions"><a className="button" href="/dashboard">View in Dashboard</a><button onClick={()=>{setPaid([]);setText("");setNote("");}}>Create another payout</button></div>}
          {[...new Set(paid.map(p=>p.hash))].map(hash=><Tx key={hash} hash={hash}/>)}
        </>:<p>Each person gets a link that only pays their address. You can take back unclaimed funds after the links expire.</p>}
      </>}
    </div>
  </section>;
}
