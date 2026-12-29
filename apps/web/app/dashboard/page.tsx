"use client";
import {useRef,useState} from "react";
import {Address,Header,Icon,Tx,occasions,useAction} from "../../lib/ui";
import {assetName} from "../../lib/config";
import {statusOf,summarize,type Status} from "../../lib/drops";
import {plural,short,timeLeft,when} from "../../lib/format";
import type {Chain,DropState} from "../../lib/api";
import {display} from "../../money";

const filters=["All","Open","Claimed","Expired","Returned"] as const;
const batch=100;

function Amounts({sums}:{sums:Map<string,bigint>}){
  return sums.size?<>{[...sums].map(([asset,amount])=><span className="money" key={asset}>{display(amount)} {assetName(asset)}</span>)}</>:<span className="money">0.00</span>;
}
const Bar=({percent}:{percent:number})=><span className="bar" aria-hidden="true"><span style={{width:percent+"%"}}/></span>;

export default function Dashboard(){
  const [address,setAddress]=useState("");
  const [rows,setRows]=useState<DropState[]>([]);
  const [more,setMore]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const [filter,setFilter]=useState<(typeof filters)[number]>("All");
  const [returned,setReturned]=useState<{hash:string;money:string}>();
  const [asked,ask]=useState<DropState>();
  const dialog=useRef<HTMLDialogElement>(null);
  const {run,busy,status,problem}=useAction();
  // The vault lists ten drops at a time, newest first.
  async function read(c:Chain,owner:string,from:DropState[]){
    const drops=new Map(from.map(d=>[d.id,d]));
    let page:DropState[];
    let start=from.length;
    do{
      page=await c.owned(owner,start);
      for(const d of page)drops.set(d.id,d);
      start+=page.length;
      setRows([...drops.values()]);
    }while(page.length===10&&start<from.length+batch);
    setMore(page.length===10);setLoaded(true);
  }
  const connect=(passkey:boolean)=>run(passkey?"passkey":"wallet",async c=>{
    const owner=passkey?await c.passkey("connect"):await c.wallet();
    setAddress(owner);
    await read(c,owner,[]);
  });
  function clawback(d:DropState){
    dialog.current?.close();
    void run(address.startsWith("C")?"passkey":"wallet",async c=>{
      setReturned(undefined);
      const hash=await c.clawback(d.id,address);
      setReturned({hash,money:money(d)});
      const updated=await c.get(d.id);
      setRows(all=>all.map(row=>row.id===d.id?updated:row));
    });
  }
  const money=(d:DropState)=>display(d.units)+" "+assetName(d.terms.asset);
  const now=Date.now(),total=summarize(rows,now);
  const shown=rows.filter(d=>filter==="All"||statusOf(d,now)===filter);
  return <main className="mx-auto max-w-5xl px-5 py-7">
    <Header/>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1>Creator dashboard</h1>
      {address&&<a className="button primary" href="/">+ New drop</a>}
    </div>
    {!address?<section className="panel empty">
      <Icon name="link-share"/>
      <h2>See every drop you’ve funded</h2>
      <p>Track claims, and take back what nobody claimed after a link expires.</p>
      <div className="actions">
        <button className="primary" disabled={busy} onClick={()=>connect(false)}>Connect wallet</button>
        <button disabled={busy} onClick={()=>connect(true)}><Icon name="passkey"/>Use passkey</button>
      </div>
      {status}{problem}
    </section>:<>
      <div className="flex flex-wrap items-center gap-3 my-3">
        <Address value={address}/>
        <button disabled={busy} onClick={()=>run("reading",c=>read(c,address,[]))}>Refresh</button>
      </div>
      {status}{problem}
      {returned&&<p className="done" role="status"><Icon name="check"/><span>{returned.money} returned to {short(address)}. <Tx hash={returned.hash}/></span></p>}
      {loaded&&!rows.length?<section className="panel empty">
        <Icon name="drop-gift"/><h2>No drops yet</h2><p>Drops you fund from this account show up here.</p><a className="button primary" href="/">Create a drop</a>
      </section>:!rows.length?<div className="panel empty" aria-hidden="true"/>:<>
        <section aria-label="Totals" className="totals">
          <div className="panel"><small>Total funded</small><Amounts sums={total.funded}/></div>
          <div className="panel"><small>Claimed</small><strong className="money">{total.percent}%</strong><Bar percent={total.percent}/><Amounts sums={total.claimed}/></div>
          <div className="panel"><small>Unclaimed</small><Amounts sums={total.unclaimed}/></div>
          <button className={total.ready.size?"panel ready":"panel"} disabled={!total.ready.size} aria-pressed={filter==="Expired"} onClick={()=>setFilter(filter==="Expired"?"All":"Expired")}>
            <small>Ready to claw back</small><Amounts sums={total.ready}/></button>
        </section>
        {(total.returned>0||more)&&<small className="mb-3">{more&&"Totals cover the "+rows.length+" newest drops. "}{total.returned>0&&"Claims from returned drops aren’t counted."}</small>}
        <div role="group" aria-label="Filter drops" className="filters">{filters.map(name=><button key={name} aria-pressed={filter===name} onClick={()=>setFilter(name)}>{name}</button>)}</div>
        {!shown.length?<section className="panel empty"><p>Nothing here is {filter.toLowerCase()}.</p></section>:
        <table role="table" className="drops">
          <thead role="rowgroup"><tr role="row">{["Drop","Amount","Progress","Status","Expires","Action"].map(name=><th role="columnheader" scope="col" key={name}>{name}</th>)}</tr></thead>
          <tbody role="rowgroup">{shown.map(d=>{
            const {terms}=d,state=statusOf(d,now),taken=terms.slots-d.remaining;
            const {name,icon}=occasions[terms.occasion]??occasions[0];
            return <tr role="row" key={String(d.id)}>
              <th role="rowheader" scope="row"><span className="flex items-center gap-2"><Icon name={icon}/>{name}</span></th>
              <td role="cell" data-label="Amount"><div><span className="money">{display(terms.per_slot*BigInt(terms.slots))} {assetName(terms.asset)}</span>{terms.slots>1&&<small>{display(terms.per_slot)} each</small>}</div></td>
              <td role="cell" data-label="Progress">{state==="Returned"?plural(terms.slots,"recipient"):<div><Bar percent={taken/terms.slots*100}/>{taken} of {terms.slots} claimed</div>}</td>
              <td role="cell" data-label="Status"><span className="pill" data-status={state}>{state}</span></td>
              <td role="cell" data-label="Expires"><time dateTime={new Date(Number(terms.expires_ms)).toISOString()} title={when(terms.expires_ms)}>{state==="Open"?timeLeft(Number(terms.expires_ms)-now):when(terms.expires_ms).replace(/, [^,]+$/,"")}</time></td>
              <td role="cell" data-label="Action" className={state==="Expired"?"":"max-md:hidden!"}>{state==="Expired"?<button disabled={busy} onClick={()=>{ask(d);dialog.current?.showModal();}}>Claw back {money(d)}</button>:"—"}</td>
            </tr>;
          })}</tbody>
        </table>}
        {more&&<button className="my-4" disabled={busy} onClick={()=>run("reading",c=>read(c,address,rows))}>Load older drops</button>}
      </>}
    </>}
    <dialog ref={dialog} aria-labelledby="clawback-title">{asked&&<>
      <h2 id="clawback-title">Claw back {money(asked)}?</h2>
      <p>It goes back to {short(address)}. The claim link stops working, and this can’t be undone.</p>
      <div className="actions"><button className="primary" onClick={()=>clawback(asked)}>Claw back {money(asked)}</button><button autoFocus onClick={()=>dialog.current?.close()}>Cancel</button></div>
    </>}</dialog>
  </main>;
}
