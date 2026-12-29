type Limiter={limit(options:{key:string}):Promise<{success:boolean}>};
export type Limits={RELAY_VISITOR:Limiter;RELAY_TOTAL:Limiter};

// Local `next start` has a single process, so a counter in memory is enough there.
function local(max:number):Limiter{
  let start=0,used=0;
  return {async limit(){
    if(Date.now()-start>60000){start=Date.now();used=0;}
    return {success:++used<=max};
  }};
}
export const localLimits=():Limits=>({RELAY_VISITOR:local(60),RELAY_TOTAL:local(60)});

// One visitor cannot use up the shared allowance. Workers share these counters across instances.
export async function withinLimits(limits:Limits,visitor:string){
  return (await limits.RELAY_VISITOR.limit({key:visitor})).success&&(await limits.RELAY_TOTAL.limit({key:"all"})).success;
}
