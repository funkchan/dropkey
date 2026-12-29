"use client";
import {useState} from "react";
import {Header,Tx,useAction} from "../../lib/ui";
import {assetName} from "../../lib/config";
import type {DropState} from "../../lib/api";
import {display} from "../../money";

export default function Dashboard(){
  const [address,setAddress]=useState("");
  const [rows,setRows]=useState<DropState[]>([]);
  const [offset,setOffset]=useState(0);
  const [hash,setHash]=useState("");
  const {run,busy,notice}=useAction();
  function load(start:number,passkey=false){
    void run(async c=>{
      const owner=address||(passkey?await c.passkey("connect"):await c.wallet());
      const drops=await c.owned(owner,start);
      setAddress(owner);setRows(drops);setOffset(start);
    });
  }
  return <main className="mx-auto max-w-5xl p-5">
    <Header/><h1>Creator dashboard</h1>
    <code>{address}</code>
    <div className="flex flex-wrap gap-3 my-3">
      <button disabled={busy} onClick={()=>load(0)}>{address?"Refresh":"Connect creator wallet"}</button>
      {!address&&<button disabled={busy} onClick={()=>load(0,true)}>Use passkey for re-drops</button>}
    </div>
    {notice}{hash&&<Tx hash={hash}/>}
    {address&&!rows.length&&<p>No drops on this page.</p>}
    {rows.map(d=>{
      const expired=d.terms.expires_ms<=BigInt(Date.now());
      const open=d.status[0]==="Open";
      return <section className="panel my-4" key={String(d.id)}>
        <strong>Drop #{String(d.id)} · {open&&expired?"Expired":d.status[0]}</strong>
        <p>{display(d.terms.per_slot)} {assetName(d.terms.asset)} per slot · {d.terms.slots} {d.terms.slots===1?"slot":"slots"} funded</p>
        <p>{open?d.remaining+" unclaimed":d.status[0]==="Filled"?"All claimed":"Remaining funds returned"} · {new Date(Number(d.terms.expires_ms)).toLocaleString()}</p>
        {open&&expired&&<button disabled={busy} onClick={()=>run(async c=>{
          if(!confirm("Return "+display(d.units)+" "+assetName(d.terms.asset)+" to "+address+"?"))return;
          setHash(await c.clawback(d.id,address));
          setRows(await c.owned(address,offset));
        })}>Claw back {display(d.units)} {assetName(d.terms.asset)}</button>}
      </section>;
    })}
    {offset>0&&<button disabled={busy} onClick={()=>load(offset-10)}>Newer</button>}
    {rows.length===10&&<button disabled={busy} onClick={()=>load(offset+10)}>Older</button>}
  </main>;
}
