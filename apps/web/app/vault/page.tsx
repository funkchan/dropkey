"use client";
import {useEffect,useState} from "react";
import {display,quote} from "../../money";
import {Header,Share,Tx,useAction,useSponsor} from "../../lib/ui";
import {config,assetName} from "../../lib/config";
import type {Activity,Chain,Receipt} from "../../lib/api";

export default function Vault(){
  const sponsored=useSponsor();
  const [address,setAddress]=useState("");
  const [balances,setBalances]=useState<[string,bigint][]>([]);
  const [activity,setActivity]=useState<Activity[]>();
  const [amount,setAmount]=useState("");
  const [asset,setAsset]=useState("XLM");
  const [to,setTo]=useState("");
  const [hash,setHash]=useState("");
  const [receipt,setReceipt]=useState<Receipt>();
  const {run,busy,notice}=useAction();
  async function refresh(c:Chain,account:string){
    const funds=await c.balances(account);
    setBalances(funds);setAddress(account);
    setActivity(undefined);
    setActivity(await c.activity(account));
  }
  useEffect(()=>{if(config.vault)void run(async c=>{
    const saved=await c.passkey("restore").catch(()=>null);
    if(saved)await refresh(c,saved);
  });},[]);
  const q=quote(amount,"1");
  const valid=q&&q.amount<=(balances.find(([k])=>k===asset)?.[1]??0n);
  return <div className="vault"><main className="mx-auto max-w-3xl p-5 grid gap-4">
    <Header dark/><h1>Your Claims</h1>
    <button disabled={busy} onClick={()=>run(async c=>refresh(c,address||await c.passkey("connect")))}>{address?"Refresh":"Sign in with Passkey"}</button>
    {notice}
    {address&&<>
      <section className="panel"><small>Passkey smart account{sponsored?" · Gasless via Channels":" · Sponsorship unavailable"}</small><code>{address}</code>
        {balances.map(([k,n])=><h2 key={k}>{display(n)} {k}</h2>)}
      </section>
      <section id="redrop" className="panel grid gap-3">
        <label>Asset<select value={asset} onChange={e=>setAsset(e.target.value)}>{balances.map(([k])=><option key={k}>{k}</option>)}</select></label>
        <label>Amount<input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        <button disabled={!sponsored||!valid||busy} onClick={()=>run(async c=>{
          if(!q||!confirm("Create a private 7-day link for "+display(q.amount)+" "+asset+"?"))return;
          setReceipt(await c.fund({occasion:0,amount:q.amount,slots:1,asset:config.tokens[asset],note:"",expires:BigInt(Math.floor(Date.now()/1000)+604800)*1000n},address));
          await refresh(c,address);
        })}>Re-Drop as Link</button>
        {receipt&&<Share receipt={receipt}/>}
        <label>Stellar destination<input value={to} onChange={e=>setTo(e.target.value.trim())}/></label>
        <button disabled={!sponsored||!valid||busy||!to} onClick={()=>run(async c=>{
          if(!q||!confirm("Send "+display(q.amount)+" "+asset+" to "+to+"?"))return;
          setHash(await c.send(address,config.tokens[asset],to,q.amount));
          await refresh(c,address);
        })}>Send to Stellar</button>
        {hash&&<Tx hash={hash}/>}
      </section>
      <h3>Recent claims · last 10,000 ledgers</h3>
      {activity?.length===0&&<p>No recent claims.</p>}
      {activity?.map(a=><p key={a.hash}>{display(a.paid)} {assetName(a.asset)} · <Tx hash={a.hash}/></p>)}
    </>}
  </main></div>;
}
