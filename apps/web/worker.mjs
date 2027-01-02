// Worker entry: the OpenNext app, the relay's limits and memory, and a header that keeps Cloudflare from editing pages.
import {DurableObject} from "cloudflare:workers";
import app from "./.open-next/worker.js";
import {admit,issue,newChallenge,redeem,reserve} from "./lib/relay-limit.ts";
import {oldHostRedirect} from "./lib/redirect.ts";

// A single object holds the counts, so every Worker instance and location shares them.
export class RelayLimiter extends DurableObject{
  allow(visitor,each,total){
    const {storage}=this.ctx;
    const next=admit(storage.kv.get("hits")??[],visitor,Date.now(),each,total);
    if(!next)return false;
    storage.kv.put("hits",next);
    storage.setAlarm(Date.now()+60000);
    return true;
  }
  // Visitor addresses are kept for a minute after the last request, then removed.
  alarm(){this.ctx.storage.kv.delete("hits");}
}

// One object per passkey account, named by its address. It holds the transaction that created the account,
// which is public. No credential ID is stored, and the first entry stays.
export class AccountDirectory extends DurableObject{
  get(){return this.ctx.storage.kv.get("account");}
  put(account){if(!this.get())this.ctx.storage.kv.put("account",account);}
}

// Challenges for signing in on a new device. Each one works once, for two minutes.
export class Challenges extends DurableObject{
  issue(){
    const {storage}=this.ctx,challenge=newChallenge();
    storage.kv.put("open",issue(storage.kv.get("open")??{},challenge,Date.now()));
    storage.setAlarm(Date.now()+120000);
    return challenge;
  }
  redeem(challenge){
    const {storage}=this.ctx,next=redeem(storage.kv.get("open")??{},challenge,Date.now());
    storage.kv.put("open",next.open);
    return next.valid;
  }
  alarm(){this.ctx.storage.kv.delete("open");}
}

// What Handavi has spent today on claims from ordinary wallets, and which transactions it already sent.
export class ClaimFees extends DurableObject{
  reserve(hash,fee){
    const {storage}=this.ctx,next=reserve(storage.kv.get("book"),hash,fee,Date.now());
    storage.kv.put("book",next.book);
    return next.answer;
  }
}

// Cloudflare adds its analytics script to HTML unless the response says no-transform. Next sets its
// own Cache-Control on error pages, so this is done here for every HTML response.
export default {
  async fetch(request,env,context){
    const redirect=oldHostRedirect(request);
    if(redirect)return redirect;
    const response=await app.fetch(request,env,context);
    if(!response.headers.get("content-type")?.startsWith("text/html"))return response;
    const page=new Response(response.body,response);
    page.headers.append("Cache-Control","no-transform");
    return page;
  }
};
