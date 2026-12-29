"use client";
import {useEffect,useRef,useState} from "react";
import {useParams} from "next/navigation";
import {display} from "../../../money";
import {Copy,DropCard,Icon,Paused,Perks,Problem,Submit,Tx,useAction,chain,useSponsor} from "../../../lib/ui";
import {describe,type Failure} from "../../../lib/failure";
import {assetName} from "../../../lib/config";
import {short,timeLeft,when} from "../../../lib/format";
import {connected} from "../../../lib/memory";
import type {DropState,Link} from "../../../lib/api";

// Which parts the link has, so the placeholder gets the right rows. Their contents are not shown, because
// anyone can write them. openLink() checks them against the drop first.
function outline(fragment:string){
  const [first,...rest]=fragment.split("."),bound=/^[GC][A-Z2-7]{55}$/.test(first);
  return {bound,note:rest.length>(bound?1:0)};
}

const Reserved=({to}:{to:string})=><p className="reserved"><strong>Reserved for <code title={to}>{short(to)}</code></strong><br/>Only this account can claim it.</p>;

function Loading({shape:{bound,note}}:{shape:ReturnType<typeof outline>}){
  return <DropCard loading occasion={0} amount="00.00" asset="XLM" corner="0d 00h left" left="1 of 1 left" note={note?"Loading":""}>
    {bound&&<p className="reserved"><strong>Loading</strong><br/>Loading</p>}
    <Perks/>
    <button className="primary" disabled><Icon name="passkey"/>Claim</button>
    {!bound&&<button disabled>Use existing passkey</button>}
  </DropCard>;
}

export default function Claim(){
  const [sponsored,retry]=useSponsor();
  const {id}=useParams<{id:string}>();
  const [drop,setDrop]=useState<DropState>();
  const [failure,setFailure]=useState<Failure>();
  const [link,setLink]=useState<Link>();
  const [linkProblem,setLinkProblem]=useState("");
  const [shape,setShape]=useState<ReturnType<typeof outline>>({bound:false,note:false});
  const [other,setOther]=useState("");
  const [hash,setHash]=useState("");
  const [time,setTime]=useState(0);
  // Browsers inside chat apps often have no passkeys, so people learn that before they tap.
  const [able,setAble]=useState(true);
  const [paidFee,setPaidFee]=useState(false);
  const {busy,label,run,status,error,problem}=useAction();
  const acting=useRef(false);
  acting.current=busy;
  useEffect(()=>{
    setShape(outline(location.hash.slice(1)));
    setAble("PublicKeyCredential" in window);
    if(!/^[1-9]\d{0,19}$/.test(id)){setFailure({code:"missing",message:""});return;}
    let stopped=false,loaded=false;
    async function refresh(){
      try{
        const c=await chain();
        const result=await c.get(BigInt(id));
        if(stopped)return;
        loaded=true;
        setDrop(result);setFailure(undefined);setTime(Date.now());
        // Check the link before asking for a passkey.
        try{setLink(c.openLink(result,location.hash.slice(1)));setLinkProblem("");}
        catch(e){setLink(undefined);setLinkProblem(describe(e).message);}
      }catch(e){if(!stopped&&!loaded)setFailure(describe(e));}
    }
    // The next check is set only when this one has ended, retries included, and waits while a claim is running.
    let timer:ReturnType<typeof setTimeout>;
    async function poll(){
      if(!acting.current)await refresh();
      if(!stopped)timer=setTimeout(poll,12000);
    }
    void poll();
    return ()=>{stopped=true;clearTimeout(timer);};
  },[id]);
  const bound=link?.bound?.to;
  const byWallet=!!bound?.startsWith("G");
  function claim(mode:"new"|"connect"|"switch"|"wallet",selfPaid=byWallet&&!sponsored){
    void run(mode==="wallet"?"wallet":"passkey",async c=>{
      if(!drop||!link)return;
      const account=mode==="wallet"?(bound&&connected()?.address===bound?bound:await c.wallet()):await c.passkey(mode);
      // Nothing is signed when the link belongs to someone else.
      if(bound&&bound!==account){setOther(account);return;}
      setOther("");
      setPaidFee(selfPaid);
      setHash(await c.claim(drop,link,account,selfPaid));
      history.replaceState(null,"",location.pathname);
    });
  }

  function card(){
    if(failure?.code==="missing")return <section className="panel empty">
      <Problem>This link doesn’t point to a drop.</Problem>
      <p>Ask the sender for the full link.</p><a className="button" href="/">Create a drop</a>
    </section>;
    if(failure)return <section className="panel empty"><Problem>Stellar isn’t answering right now.</Problem><p>Your drop is safe. This page keeps trying, or you can reload it now.</p><button onClick={()=>location.reload()}>Try again</button></section>;
    const open=drop?.status[0]==="Open",expired=!!drop&&drop.terms.expires_ms<=BigInt(time);
    if(!drop||(open&&!expired&&!linkProblem&&sponsored===null))return <Loading shape={shape}/>;
    const {terms}=drop;
    const amount=display(terms.per_slot),asset=assetName(terms.asset),money=amount+" "+asset;
    const face={occasion:terms.occasion,amount,asset,note:link?.note};
    if(hash)return <DropCard {...face} claimed corner={<><Icon name="check"/>Claimed</>}>
      <p>{byWallet?"Paid to your wallet.":"It’s in your account."}{!paidFee&&" You paid no network fee."}</p>
      {!byWallet&&<a className="button primary" href="/vault">Open Your Claims</a>}
      <div className="actions">{byWallet?<a className="button" href="/">Send money by link</a>:<a className="button" href="/vault#redrop">Re-Drop as Link</a>}<Tx button hash={hash}/></div>
    </DropCard>;
    if(!open)return <DropCard {...face} corner={drop.status[0]==="Filled"?"All claimed":"Returned"}>
      <p>{drop.status[0]==="Filled"?"Nothing is left in this drop. If you claimed it, the money is in your account.":"The sender took this drop back. Ask them for a new link."}</p>
      {drop.status[0]==="Filled"&&<a className="button" href="/vault">Open Your Claims</a>}
    </DropCard>;
    if(expired)return <DropCard {...face} corner="Expired"><p>This drop ended on {when(terms.expires_ms)}. Ask the sender for a new link.</p></DropCard>;
    return <DropCard {...face} left={drop.remaining+" of "+terms.slots+" left"}
      corner={<time dateTime={new Date(Number(terms.expires_ms)).toISOString()} title={"Expires "+when(terms.expires_ms)}>{timeLeft(Number(terms.expires_ms)-time)}</time>}>
      {linkProblem?<Problem>{linkProblem}</Problem>:error?.code==="claim:5"?<>
        <p role="alert"><strong>You already claimed this drop.</strong></p>
        {!byWallet&&<a className="button primary" href="/vault">Open Your Claims</a>}
      </>:!byWallet&&!able?<>
        <Problem>This browser can’t use passkeys. Open this link in Safari or Chrome to claim.</Problem>
        <Copy primary text={location.href}>Copy link</Copy>
      </>:!byWallet&&!sponsored?<Paused what="Claims" retry={retry}/>:<>
        {bound&&<Reserved to={bound}/>}
        {(!byWallet||sponsored)&&<Perks wallet={byWallet}/>}
        {other&&bound?<>
          <Problem>This drop is for {short(bound)}. You’re using {short(other)}.</Problem>
          <Submit label={label} onClick={()=>claim(byWallet?"wallet":"switch")}>{byWallet?"Switch wallet":"Switch passkey"}</Submit>
        </>:<>
          <Submit label={label} icon={byWallet?undefined:"passkey"} onClick={()=>claim(byWallet?"wallet":bound?"connect":"new")}>Claim {money} with {byWallet?"your wallet":"Passkey"}</Submit>
          {byWallet?!sponsored&&<p>The fee sponsor is off right now, so your wallet pays the network fee, about 0.01 XLM.</p>:!bound&&<button disabled={busy} onClick={()=>claim("connect")}>Use existing passkey</button>}
        </>}
        {problem}
        {byWallet&&error?.code==="sponsor"&&<button disabled={busy} onClick={()=>claim("wallet",true)}>Claim now and pay the fee (about 0.01 XLM)</button>}
      </>}
    </DropCard>;
  }
  return <main className="claim">
    <img width="140" className="mx-auto" src="/brand/dropkey-lockup-light.svg" alt="Dropkey"/>
    <small>Stellar Testnet</small>
    <h1 className="sr-only">Claim your drop</h1>
    <div className="sr-only">{status}</div>
    {card()}
  </main>;
}
