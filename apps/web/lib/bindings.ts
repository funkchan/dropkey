import {getCloudflareContext} from "@opennextjs/cloudflare";
import {issue,localLimiter,newChallenge,redeem,reserve,type Book,type Limiter,type Open} from "./relay-limit";
import type {Account} from "./api";

type Later<T>=T|Promise<T>;
export type Directory={get():Later<Account|undefined>; put(account:Account):Later<void>};
export type Challenges={issue():Later<string>; redeem(challenge:string):Later<boolean>};
export type Fees={reserve(hash:string,fee:number):Later<"ok"|"repeated"|"spent">};
type Named<T>={getByName(name:string):T};
type Bindings={RELAY_LIMITER:Named<Limiter>; ACCOUNTS:Named<Directory>; CHALLENGES:Named<Challenges>; CLAIM_FEES:Named<Fees>};

// Durable Objects on Workers, plain memory under a local `next start`.
function bindings():Bindings|undefined{
  try{return getCloudflareContext().env as unknown as Bindings;}catch{return undefined;}
}

const limiters=new Map<string,Limiter>();
// Each kind of request has its own allowance, so one cannot use up another's.
export function limiter(name:"all"|"challenge"|"lookup"|"claim"|"claimant"):Limiter{
  const shared=bindings()?.RELAY_LIMITER.getByName(name);
  if(shared)return shared;
  if(!limiters.has(name))limiters.set(name,localLimiter());
  return limiters.get(name)!;
}
export const visitor=(request:Request)=>request.headers.get("cf-connecting-ip")??"local";

const accounts=new Map<string,Account>();
export const directory=(contract:string):Directory=>bindings()?.ACCOUNTS.getByName(contract)??
  {get:()=>accounts.get(contract),put:account=>{if(!accounts.has(contract))accounts.set(contract,account);}};

let open:Open={},book:Book|undefined;
export const challenges=():Challenges=>bindings()?.CHALLENGES.getByName("all")??{
  issue(){const challenge=newChallenge();open=issue(open,challenge,Date.now());return challenge;},
  redeem(challenge){const next=redeem(open,challenge,Date.now());open=next.open;return next.valid;}
};
export const fees=():Fees=>bindings()?.CLAIM_FEES.getByName("all")??
  {reserve(hash,fee){const next=reserve(book,hash,fee,Date.now());book=next.book;return next.answer;}};
