import type {DropState} from "./api";

export type Status="Open"|"Claimed"|"Expired"|"Returned";
// Drops funded together as one payout share everything but the amount and the number of recipients.
const same=(a:Uint8Array,b:Uint8Array)=>a.length===b.length&&a.every((byte,i)=>byte===b[i]);
export const together=(drops:DropState[],d:DropState,now:number)=>d.terms.occasion!==1?[d]:drops.filter(o=>statusOf(o,now)==="Open"&&o.terms.occasion===1&&
  o.terms.asset===d.terms.asset&&o.terms.expires_ms===d.terms.expires_ms&&same(o.terms.metadata_hash,d.terms.metadata_hash));

// The vault stores 32 bytes about the note and never reads them. Drops made since link keys are unique hold
// this mark, a random 12-byte nonce and half a hash of the note. Older drops hold only the note's hash.
export const saltMark=[0x44,0x4b,0x4e,0x33];
export const salted=(metadata:Uint8Array)=>metadata.length===32&&saltMark.every((byte,i)=>metadata[i]===byte);
// SHA-256 of an empty note.
const blank=[0xe3,0xb0,0xc4,0x42,0x98,0xfc,0x1c,0x14];
export const hasNote=({terms:{metadata_hash:m}}:DropState)=>blank.some((byte,i)=>m[i+(salted(m)?16:0)]!==byte);

// Recipients are not on-chain. A pasted list belongs to a payout when it has the right number of people for each amount.
export function assign(drops:DropState[],rows:{to:string;amount:bigint}[]):string[][]|undefined{
  const lists=drops.map(d=>rows.filter(row=>row.amount===d.terms.per_slot).map(row=>row.to));
  const fits=lists.every((list,i)=>list.length===drops[i].terms.slots)&&lists.flat().length===rows.length;
  return fits?lists:undefined;
}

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
