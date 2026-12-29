// Worker entry: the OpenNext app, the relay limiter, the account directory and a header that keeps Cloudflare from editing pages.
import {DurableObject} from "cloudflare:workers";
import app from "./.open-next/worker.js";
import {admit} from "./lib/relay-limit.ts";

// A single object holds the counts, so every Worker instance and location shares them.
export class RelayLimiter extends DurableObject{
  allow(visitor){
    const {storage}=this.ctx;
    const next=admit(storage.kv.get("hits")??[],visitor,Date.now());
    if(!next)return false;
    storage.kv.put("hits",next);
    storage.setAlarm(Date.now()+60000);
    return true;
  }
  // Visitor addresses are kept for a minute after the last request, then removed.
  alarm(){this.ctx.storage.kv.delete("hits");}
}

// One object per passkey, named by its credential ID. It holds the account's address and the transaction
// that created it, both public. The first entry stays.
export class AccountDirectory extends DurableObject{
  get(){return this.ctx.storage.kv.get("account");}
  put(account){if(!this.get())this.ctx.storage.kv.put("account",account);}
}

// Cloudflare adds its analytics script to HTML unless the response says no-transform. Next sets its
// own Cache-Control on error pages, so this is done here for every HTML response.
export default {
  async fetch(request,env,context){
    const response=await app.fetch(request,env,context);
    if(!response.headers.get("content-type")?.startsWith("text/html"))return response;
    const page=new Response(response.body,response);
    page.headers.append("Cache-Control","no-transform");
    return page;
  }
};
