"use client";
import {useEffect,useState} from "react";
import {useParams} from "next/navigation";
import {display} from "../../../money";
import {Tx,useAction,chain,useSponsor} from "../../../lib/ui";
import {assetName} from "../../../lib/config";
import type {DropState} from "../../../lib/api";

export default function Claim(){
  const sponsored=useSponsor();
  const {id}=useParams<{id:string}>();
  const [drop,setDrop]=useState<DropState>();
  const [problem,setProblem]=useState("");
  const [hash,setHash]=useState("");
  const [time,setTime]=useState(0);
  const {busy,run,notice}=useAction();
  useEffect(()=>{
    let stopped=false;
    async function refresh(){
      try{
        if(!/^[1-9]\d{0,19}$/.test(id))throw Error("Invalid drop ID");
        const result=await (await chain()).get(BigInt(id));
        if(!stopped){setDrop(result);setProblem("");setTime(Date.now());}
      }catch(e){if(!stopped)setProblem(e instanceof Error?e.message:"Drop unavailable");}
    }
    void refresh();
    const timer=setInterval(refresh,12000);
    return ()=>{stopped=true;clearInterval(timer);};
  },[id]);
  function claim(mode:"new"|"connect"){
    void run(async c=>{
      if(!drop)return;
      const seed=location.hash.slice(1);
      if(drop.terms.link_key&&!seed)throw Error("Open the complete private link, including its fragment.");
      const account=await c.passkey(mode);
      setHash(await c.claim(drop,seed,account));
      history.replaceState(null,"",location.pathname);
    });
  }
  return <main className="mx-auto max-w-[440px] px-4 py-10 text-center">
    <img width="140" className="mx-auto" src="/brand/dropkey-lockup-light.svg" alt="Dropkey"/>
    <small>Stellar Testnet · Drop #{id}</small>
    {hash?<section className="panel unseal grid gap-5 mt-6">
      <h2>Claimed</h2><Tx hash={hash}/><a href="/vault">Your Claims</a><a href="/vault#redrop">Re-Drop as Link</a>
    </section>:problem?<p role="alert">{problem}</p>:!drop?<p>Reading Stellar…</p>:
      <article data-kind={drop.terms.occasion}>
        <img className="mx-auto" width="56" src={"/brand/icons/"+["cash-envelope","payout-slip","drop-gift","bounty-trophy"][drop.terms.occasion]+".svg"} alt=""/>
        <h2>{display(drop.terms.per_slot)} {assetName(drop.terms.asset)}</h2>
        <p>{drop.remaining} of {drop.terms.slots} left</p>
        <p>Expires {new Date(Number(drop.terms.expires_ms)).toLocaleString()}</p>
        {drop.status[0]!=="Open"?<strong>{drop.status[0]}</strong>:
          drop.terms.expires_ms<=BigInt(time)?<strong>Expired</strong>:!sponsored?<p>{sponsored===null?"Checking sponsorship…":"Passkey sponsorship unavailable."}</p>:<>
            <small>Zero gas · WebAuthn Passkey</small>
            <button className="primary" disabled={busy} onClick={()=>claim("new")}>Claim {display(drop.terms.per_slot)} {assetName(drop.terms.asset)} with Passkey</button>
            <button disabled={busy} onClick={()=>claim("connect")}>Use existing passkey</button>
          </>}
        {notice}
      </article>}
  </main>;
}
