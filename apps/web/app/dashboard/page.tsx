"use client";
import {useEffect,useRef,useState} from "react";
import {Address,Header,Icon,PaymentList,PrivateLink,Submit,Tx,occasions,useAction} from "../../lib/ui";
import {assetName,config} from "../../lib/config";
import {download} from "../../lib/csv";
import {connected,recall,remember} from "../../lib/memory";
import {parsePayouts} from "../../payouts";
import {assign,hasNote,statusOf,summarize,together} from "../../lib/drops";
import {plural,short,timeLeft,when} from "../../lib/format";
import type {Chain,DropState,Payment} from "../../lib/api";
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
  // The drops whose links are on show. Without links yet, the dialog asks for the payout's list.
  const [shared,setShared]=useState<{drops:DropState[];links?:Omit<Payment,"hash">[];qr?:string;noteLost?:boolean}>();
  const [making,setMaking]=useState<bigint>();
  const [list,setList]=useState("");
  const [mismatch,setMismatch]=useState("");
  const links=useRef<HTMLDialogElement>(null);
  const {run,busy,label,status,problem}=useAction();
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
    if(owner!==address){setRows([]);setLoaded(false);setReturned(undefined);}
    setAddress(owner);
    await read(c,owner,[]);
  });
  // Reading drops needs no approval, so a wallet already chosen in this tab opens its dashboard directly.
  useEffect(()=>{
    const known=connected()?.address;
    if(known)void run("reading",async c=>{setAddress(known);await read(c,known,[]);});
  },[]);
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
  // Makes the links again from the sender's signature. Only the note and recipients come from this browser.
  function make(drops:DropState[],known:{note:string;to?:string[]}[]){
    const noteLost=hasNote(drops[0])&&!known[0].note;
    setMaking(drops[0].id);
    void run(address.startsWith("C")?"passkey":"links",async c=>{
      const made=await c.links(address,drops.map((drop,i)=>({drop,...known[i]})));
      drops.forEach((d,i)=>{if(known[i].to)remember(config.vault,d.id,known[i]);});
      setShared({drops,links:made,noteLost,qr:known[0].to?undefined:await c.qr(made[0].url)});
      if(!links.current?.open)links.current?.showModal();
    });
  }
  function show(d:DropState){
    const drops=together(rows,d,Date.now()),known=drops.map(o=>recall(config.vault,o.id)),payout=d.terms.occasion===1;
    setList("");setMismatch("");
    if(payout&&known.some(k=>!k?.to)){setShared({drops});links.current?.showModal();return;}
    make(drops,known.map(k=>({note:k?.note??"",to:payout?k?.to:undefined})));
  }
  function useList(drops:DropState[]){
    const {rows:people,problems}=parsePayouts(list),to=problems.length?undefined:assign(drops,people);
    if(!to){setMismatch(problems[0]??"This list doesn’t match the payout. It needs "+drops.map(d=>(d.terms.slots===1?"1 address":d.terms.slots+" addresses")+" at "+display(d.terms.per_slot)).join(", ")+".");return;}
    setMismatch("");
    make(drops,to.map((to,i)=>({note:recall(config.vault,drops[i].id)?.note??"",to})));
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
      <p>Track claims, get your links again, and take back what nobody claimed after a link expires.</p>
      <div className="actions">
        <button className="primary" disabled={busy} onClick={()=>connect(false)}>Connect wallet</button>
        <button className="quiet" disabled={busy} onClick={()=>connect(true)}>I re-dropped with a passkey</button>
      </div>
      {status}{problem}
    </section>:<>
      <div className="flex flex-wrap items-center gap-3 my-3">
        <Address value={address}/>
        <button disabled={busy} onClick={()=>run("reading",c=>read(c,address,[]))}>Refresh</button>
        <button className="quiet" disabled={busy} onClick={()=>connect(false)}>Use another wallet</button>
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
        {!shown.length?<section className="panel empty"><p>Nothing here is {filter.toLowerCase()}.</p><button onClick={()=>setFilter("All")}>Show all drops</button></section>:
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
              <td role="cell" data-label="Action" className={state==="Expired"||state==="Open"?"":"max-md:hidden!"}>{state==="Open"?<Submit className="" disabled={busy} label={making===d.id?label:undefined} onClick={()=>show(d)}>{terms.occasion===1?"Show links":"Show link"}</Submit>:state==="Expired"?<button disabled={busy} onClick={()=>{ask(d);dialog.current?.showModal();}}>Claw back {money(d)}</button>:"—"}</td>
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
    <dialog ref={links} className="wide" aria-labelledby="links-title" onClose={()=>setShared(undefined)}>{shared&&<>
      <h2 id="links-title">{shared.drops[0].terms.occasion===1?"Payout links":"Your private link"}</h2>
      {!shared.links?<>
        <p>This browser doesn’t have the recipients of this payout, and they aren’t stored on-chain. Paste the same list you funded.</p>
        <label>Recipients, one per line: address, amount<textarea rows={6} spellCheck={false} value={list} aria-invalid={!!mismatch} onChange={e=>setList(e.target.value)}/></label>
        {mismatch&&<p role="alert" className="problem"><Icon name="alert"/><span>{mismatch}</span></p>}
        <Submit label={label} disabled={!list.trim()} onClick={()=>useList(shared.drops)}>Make the links</Submit>
        {problem}
      </>:shared.qr?<>
        <p>Anyone with this link or QR code can claim.{shared.noteLost&&" This browser doesn’t have your note, so the link leaves it out."}</p>
        <PrivateLink url={shared.links[0].url} qr={shared.qr}/>
        <a className="button" href={shared.qr} download="handavi-qr.png">Download QR</a>
      </>:<>
        <p>Each link only pays the address beside it.{shared.noteLost&&" This browser doesn’t have your reference ID, so the links leave it out."}</p>
        <PaymentList rows={shared.links} asset={assetName(shared.drops[0].terms.asset)} links={shared.links}/>
        <button className="primary" onClick={()=>download(shared.links!,assetName(shared.drops[0].terms.asset))}>Download all links (CSV)</button>
      </>}
      <button onClick={()=>links.current?.close()}>Close</button>
    </>}</dialog>
  </main>;
}
