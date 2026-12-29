import {getCloudflareContext} from "@opennextjs/cloudflare";
import {localLimiter,type Limiter} from "./relay-limit";
import type {Account} from "./api";

// Durable Objects on Workers, plain memory under a local `next start`.
export type Directory={get():Promise<Account|undefined>|Account|undefined; put(account:Account):Promise<void>|void};
type Bindings={RELAY_LIMITER:{getByName(name:string):Limiter}; ACCOUNTS:{getByName(name:string):Directory}};
function bindings():Bindings|undefined{
  try{return getCloudflareContext().env as unknown as Bindings;}catch{return undefined;}
}

const limiters=new Map<string,Limiter>();
export function limiter(name:"all"|"lookup"):Limiter{
  const shared=bindings()?.RELAY_LIMITER.getByName(name);
  if(shared)return shared;
  if(!limiters.has(name))limiters.set(name,localLimiter());
  return limiters.get(name)!;
}
const accounts=new Map<string,Account>();
export const directory=(credential:string):Directory=>bindings()?.ACCOUNTS.getByName(credential)??
  {get:()=>accounts.get(credential),put:account=>{accounts.set(credential,account);}};
