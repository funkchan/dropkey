"use client";
import {useEffect,useState} from "react";
import {display,quote} from "../../money";
import {addressProblem} from "../../payouts";
import {Address,Header,Icon,Paused,Problem,Share,Submit,Tx,chain,useAction,useSponsor,type Funded} from "../../lib/ui";
import {config,assetName} from "../../lib/config";
import {short} from "../../lib/format";
import type {Activity,Chain} from "../../lib/api";

// What the user agreed to. The action uses these values, not whatever the form says later.
type Plan={to?:string;amount:bigint;asset:string};

export default function Vault(){
  const [sponsored,retry]=useSponsor();
  const [restoring,setRestoring]=useState(!!config.vault);
  const [address,setAddress]=useState("");
  const [balances,setBalances]=useState<[string,bigint][]>([]);
  const [activity,setActivity]=useState<Activity[]>();
  const [amount,setAmount]=useState("");
  const [asset,setAsset]=useState("XLM");
  const [to,setTo]=useState("");
  const [checked,check]=useState(false);
  const [plan,setPlan]=useState<Plan>();
  const [hash,setHash]=useState("");
  const [drop,setDrop]=useState<Funded>();
  const {run,busy,label,status,problem}=useAction();
  async function refresh(c:Chain,account:string){
    const funds=await c.balances(account);
    setBalances(funds);setAddress(account);
    setActivity(undefined);
    setActivity(await c.activity(account));
  }
  // Opens a saved session without a prompt. If there is none, the sign-in button is enough.
  useEffect(()=>{if(config.vault)void (async()=>{
    try{
      const c=await chain();
      await refresh(c,await c.passkey("restore"));
    }catch{/* signed out */}finally{setRestoring(false);}
  })();},[]);
  const q=quote(amount,"1"),balance=balances.find(([k])=>k===asset)?.[1]??0n;
  const tooMuch=q&&q.amount>balance;
  const wrong=to?addressProblem(to):undefined;
  const ready=sponsored&&q&&!tooMuch&&!plan&&!busy;
  function confirm(){
    if(!plan)return;
    void run("passkey",async c=>{
      try{
        if(plan.to){setHash("");setHash(await c.send(address,config.tokens[plan.asset],plan.to,plan.amount));}
        else setDrop({receipt:await c.fund({occasion:0,amount:plan.amount,slots:1,asset:config.tokens[plan.asset],note:"",expires:BigInt(Math.floor(Date.now()/1000)+604800)*1000n},address),
          occasion:0,amount:plan.amount,asset:plan.asset,note:"",days:7});
      }finally{setPlan(undefined);}
      await refresh(c,address);
    });
  }
  const confirmation=plan&&<div className="confirm" role="group" aria-label="Confirm">
    <p>{plan.to?<>Send {display(plan.amount)} {plan.asset} to <code title={plan.to}>{short(plan.to)}</code>? This can’t be undone.</>:<>Create a private 7-day link for {display(plan.amount)} {plan.asset}?</>}</p>
    <div className="actions"><Submit autoFocus label={label} onClick={confirm}>{plan.to?"Send "+display(plan.amount)+" "+plan.asset:"Create link"}</Submit>
      <button disabled={busy} onClick={()=>setPlan(undefined)}>Cancel</button></div>
  </div>;
  return <div className="vault"><main className="mx-auto max-w-3xl px-5 py-7 grid gap-4">
    <Header dark/><h1>Your Claims</h1>
    {restoring&&!address?<section className="panel empty" aria-busy="true" aria-label="Opening your account"/>:!address?<section className="panel empty">
      <Icon name="passkey"/><h2>Open your account</h2><p>Drops you claim are kept in a Stellar account that only your passkey can open. It works on any device that has your passkey. New here? You get an account when you claim your first drop.</p>
      <Submit label={label} icon="passkey" onClick={()=>run("passkey",async c=>refresh(c,await c.passkey("connect")))}>Sign in with Passkey</Submit>
      <div className="sr-only">{status}</div>{problem}
    </section>:<>
      <section className="panel grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><Address value={address}/>
          <button disabled={busy} onClick={()=>run("reading",c=>refresh(c,address))}>Refresh</button></div>
        <div className="balances">{balances.map(([k,n])=><p key={k}><span className="sum">{display(n)}</span> <span className="chip">{k}</span></p>)}</div>
        {sponsored?<p><span className="pill">No fee for you</span></p>:sponsored===false&&<Paused what="Sending and re-drops" retry={retry}/>}
      </section>
      <section id="redrop" className="panel grid gap-3">
        <h2>Send or re-drop</h2>
        <label>Asset<select disabled={!!plan} value={asset} onChange={e=>setAsset(e.target.value)}>{balances.map(([k])=><option key={k}>{k}</option>)}</select></label>
        <label>Amount<input disabled={!!plan} inputMode="decimal" placeholder="0.00" value={amount} aria-invalid={!!tooMuch} aria-describedby={tooMuch?"amount-problem":undefined} onChange={e=>setAmount(e.target.value)}/></label>
        {tooMuch&&<Problem id="amount-problem">You have {display(balance)} {asset}.</Problem>}
        <button disabled={!ready} onClick={()=>q&&setPlan({amount:q.amount,asset})}>Re-Drop as Link</button>
        {plan&&!plan.to&&confirmation}
        {drop&&<Share key={drop.receipt.hash} drop={drop} again={{label:"Done",act:()=>setDrop(undefined)}}/>}
        <label>Stellar destination<input disabled={!!plan} value={to} placeholder="G… or C…" autoComplete="off" spellCheck={false} aria-invalid={checked&&!!wrong} aria-describedby={checked&&wrong?"to-problem":undefined}
          onBlur={()=>check(true)} onChange={e=>{check(false);setTo(e.target.value.trim());}}/></label>
        {checked&&wrong&&<Problem id="to-problem">{wrong[0].toUpperCase()+wrong.slice(1)}</Problem>}
        <button disabled={!ready||!to} onClick={()=>{check(true);if(q&&!wrong)setPlan({amount:q.amount,asset,to});}}>Send to Stellar</button>
        {plan?.to&&confirmation}
        <div className={plan?"sr-only":""}>{status}</div>{problem}
        {hash&&<p className="done" role="status"><Icon name="check"/><span>Sent. <Tx hash={hash}/></span></p>}
      </section>
      <section className="grid gap-2">
        <h2>Recent claims</h2>
        {activity?.length===0&&<p>No claims in the last few hours. Older ones are still in your balance.</p>}
        {activity?.map(a=><p className="activity" key={a.hash}><span className="money">{display(a.paid)} {assetName(a.asset)}</span><Tx hash={a.hash}/></p>)}
      </section>
    </>}
  </main></div>;
}
