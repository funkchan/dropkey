export type Hit=[visitor:string,at:number];
export type Limiter={allow(visitor:string):boolean|Promise<boolean>};

// Counts sponsored requests over the last minute. One visitor cannot use up the shared allowance.
// Returns the hits to remember, or null when the request is over a limit.
export function admit(hits:Hit[],visitor:string,now:number,each=30,total=60):Hit[]|null{
  const recent=hits.filter(([,at])=>now-at<60000);
  const own=recent.filter(([who])=>who===visitor).length;
  return own>=each||recent.length>=total?null:[...recent,[visitor,now]];
}

// Local `next start` has a single process and visitor. On Workers, RelayLimiter in worker.mjs does this.
export function localLimiter():Limiter{
  let hits:Hit[]=[];
  return {allow(visitor){
    const next=admit(hits,visitor,Date.now(),60);
    if(next)hits=next;
    return !!next;
  }};
}
