export type Config = {
  vault:string; tokens: Record<string,string>; wasm:string; verifier:string; appUrl:string;
};
export type DropState = {
  id:bigint; creator:string; remaining:number; units:bigint; status:string[];
  terms:{occasion:number; asset:string; per_slot:bigint; slots:number; expires_ms:bigint; metadata_hash:Uint8Array; link_key?:Uint8Array; code_hash?:Uint8Array};
};
export type Draft = {occasion:number; asset:string; amount:bigint; slots:number; expires:bigint; note:string};
// An open link carries a key anyone can use. A bound link only works for one address.
export type Link = {note:string; seed?:string; bound?:{to:string; signature:Uint8Array}};
export type Payment = {to:string; amount:bigint; id:bigint; hash:string; url:string};
export type Receipt = {hash:string; url:string; qr:string};
export type Activity = {hash:string; id:bigint; paid:bigint; asset:string};
export type Progress = "passkey"|"wallet"|"stellar";
export interface Chain {
  wallet():Promise<string>;
  passkey(mode:"new"|"connect"|"switch"|"restore"):Promise<string>;
  fund(draft:Draft,account?:string):Promise<Receipt>;
  payout(draft:Omit<Draft,"amount"|"slots">,rows:{to:string;amount:bigint}[],onFunded:(payments:Payment[])=>void):Promise<void>;
  get(id:bigint):Promise<DropState>;
  owned(creator:string,offset:number):Promise<DropState[]>;
  clawback(id:bigint,creator:string):Promise<string>;
  openLink(d:DropState,fragment:string):Link;
  claim(d:DropState,link:Link,account:string):Promise<string>;
  balances(account:string):Promise<[string,bigint][]>;
  activity(account:string):Promise<Activity[]>;
  send(account:string,asset:string,to:string,amount:bigint):Promise<string>;
}
export type Sponsor = (body:unknown,config:Config,key:string)=>Promise<string>;
