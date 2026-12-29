"use client";
import {useEffect,useState} from "react";
import {useParams} from "next/navigation";
import {display} from "../../../money";
import {Tx,useAction,chain,useSponsor} from "../../../lib/ui";
import {assetName} from "../../../lib/config";
import type {DropState,Link} from "../../../lib/api";

export default function Claim(){
  const sponsored=useSponsor();
  const {id}=useParams<{id:string}>();
  const [drop,setDrop]=useState<DropState>();
  const [problem,setProblem]=useState("");
  const [link,setLink]=useState<Link>();
  const [linkProblem,setLinkProblem]=useState("");
  const [hash,setHash]=useState("");
  const [time,setTime]=useState(0);
  const {busy,run,notice}=useAction();
  useEffect(()=>{
    let stopped=false;
    async function refresh(){
      try{
        if(!/^[1-9]\d{0,19}$/.test(id))throw Error("Invalid drop ID");
        const c=await chain();
        const result=await c.get(BigInt(id));
        if(stopped)return;
        setDrop(result);setProblem("");setTime(Date.now());
        // Check the link before asking for a passkey.
        try{setLink(c.openLink(result,location.hash.slice(1)));setLinkProblem("");}
        catch(e){setLink(undefined);setLinkProblem((e as Error).message);}
      }catch(e){if(!stopped)setProblem(e instanceof Error?e.message:"Drop unavailable");}
    }
    void refresh();
    const timer=setInterval(refresh,12000);
    return ()=>{stopped=true;clearInterval(timer);};
  },[id]);
  const bound=link?.bound?.to;
  const byWallet=!!bound?.startsWith("G");
  function claim(mode:"new"|"connect"|"wallet"){
    void run(async c=>{
      if(!drop||!link)return;
      const account=mode==="wallet"?await c.wallet():await c.passkey(mode);
      setHash(await c.claim(drop,link,account));
      history.replaceState(null,"",location.pathname);
    });
  }
  return <main className="mx-auto max-w-[440px] px-4 py-10 text-center">
    <img width="140" className="mx-auto" src="/brand/dropkey-lockup-light.svg" alt="Dropkey"/>
    <small>Stellar Testnet · Drop #{id}</small>
    {hash&&drop?<section className="panel unseal grid gap-5 mt-6">
      <h2>{display(drop.terms.per_slot)} {assetName(drop.terms.asset)} claimed</h2>
      {link?.note&&<p>{link.note}</p>}
      <p>{byWallet?"Paid to your wallet.":"You paid no network fee."}</p><Tx hash={hash}/><a href="/vault">Your Claims</a><a href="/vault#redrop">Re-Drop as Link</a>
    </section>:problem?<section className="panel mt-6"><p role="alert">{problem}</p></section>:!drop?<section className="panel mt-6"><p>Reading Stellar…</p></section>:
      <article data-kind={drop.terms.occasion}>
        <img className="mx-auto" width="56" src={"/brand/icons/"+["cash-envelope","payout-slip","drop-gift","bounty-trophy"][drop.terms.occasion]+".svg"} alt=""/>
        <h2>{display(drop.terms.per_slot)} {assetName(drop.terms.asset)}</h2>
        {link?.note&&<p>{link.note}</p>}
        {!bound&&<p>{drop.remaining} of {drop.terms.slots} left</p>}
        <p>Expires {new Date(Number(drop.terms.expires_ms)).toLocaleString()}</p>
        {drop.status[0]!=="Open"?<strong>{drop.status[0]==="Filled"?"All claimed":"Returned to the sender"}</strong>:
          drop.terms.expires_ms<=BigInt(time)?<strong>Expired</strong>:linkProblem?<p role="alert">{linkProblem}</p>:byWallet?<>
            <small>Reserved for {bound}</small>
            <button className="primary" disabled={busy} onClick={()=>claim("wallet")}>Claim {display(drop.terms.per_slot)} {assetName(drop.terms.asset)} with your wallet</button>
            <p>Your wallet pays the small network fee.</p>
          </>:!sponsored?<p>{sponsored===null?"Checking sponsorship…":"Passkey sponsorship unavailable."}</p>:<>
            <small>Zero gas · WebAuthn Passkey</small>
            {bound&&<small>Reserved for {bound}</small>}
            <button className="primary" disabled={busy} onClick={()=>claim(bound?"connect":"new")}>Claim {display(drop.terms.per_slot)} {assetName(drop.terms.asset)} with Passkey</button>
            {!bound&&<button disabled={busy} onClick={()=>claim("connect")}>Use existing passkey</button>}
          </>}
        {notice}
      </article>}
  </main>;
}
