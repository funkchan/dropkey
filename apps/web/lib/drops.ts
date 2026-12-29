import type {DropState} from "./api";

export type Status="Open"|"Claimed"|"Expired"|"Returned";
type Sums=Map<string,bigint>;

export function statusOf(d:DropState,now:number):Status{
  if(d.status[0]==="Filled")return "Claimed";
  if(d.status[0]!=="Open")return "Returned";
  return d.terms.expires_ms<=BigInt(now)?"Expired":"Open";
}

// Assets have no common price here, so amounts are summed per asset and progress counts claims.
export function summarize(drops:DropState[],now:number){
  const sums={funded:new Map() as Sums,claimed:new Map() as Sums,unclaimed:new Map() as Sums,ready:new Map() as Sums};
  let slots=0,taken=0,returned=0;
  const add=(sum:Sums,asset:string,amount:bigint)=>{if(amount)sum.set(asset,(sum.get(asset)??0n)+amount);};
  for(const d of drops){
    const {asset,per_slot}=d.terms,status=statusOf(d,now);
    add(sums.funded,asset,per_slot*BigInt(d.terms.slots));
    // The vault clears a returned drop's counts, so how much of it was claimed is unknown.
    if(status==="Returned"){returned++;continue;}
    slots+=d.terms.slots;taken+=d.terms.slots-d.remaining;
    add(sums.claimed,asset,per_slot*BigInt(d.terms.slots-d.remaining));
    add(sums.unclaimed,asset,d.units);
    if(status==="Expired")add(sums.ready,asset,d.units);
  }
  return {...sums,returned,percent:slots?Math.floor(taken/slots*100):0};
}
