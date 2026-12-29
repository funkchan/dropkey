// Worker entry: the OpenNext app plus the relay limiter.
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
export default app;
