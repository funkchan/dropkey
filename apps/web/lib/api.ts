export type Config = {
  vault:string; batch:string; tokens: Record<string,string>; wasm:string; verifier:string; appUrl:string;
};
export type DropState = {
  id:bigint; creator:string; remaining:number; units:bigint; status:string[];
  terms:{occasion:number; asset:string; per_slot:bigint; slots:number; expires_ms:bigint; metadata_hash:Uint8Array; link_key?:Uint8Array; code_hash?:Uint8Array};
};
// `nonce` makes a drop unlike every other one. The chain code adds it before funding. See integrations/keys.ts.
export type Draft = {occasion:number; asset:string; amount:bigint; slots:number; expires:bigint; note:string; nonce?:Uint8Array};
// An open link carries a key anyone can use. A bound link only works for one address.
export type Link = {note:string; seed?:string; bound?:{to:string; signature:Uint8Array}};
export type Payment = {to:string; amount:bigint; id:bigint; hash:string; url:string};
// `recoverable` means the sender can show the link again from the dashboard.
export type Receipt = {hash:string; url:string; qr:string; recoverable:boolean};
export type Activity = {hash:string; id:bigint; paid:bigint; asset:string};
// How a passkey account was created. All of it is public, and the passkey library checks it on Stellar.
export type Account = {contract:string; hash:string; ledger:number};
export type Progress = "passkey"|"links"|"wallet"|"quick"|"stellar";
export interface Chain {
  wallet():Promise<string>;
  passkey(mode:"new"|"connect"|"switch"|"restore"):Promise<string>;
  fund(draft:Draft,creator:string):Promise<Receipt>;
  payout(draft:Omit<Draft,"amount"|"slots">,creator:string,rows:{to:string;amount:bigint}[],onFunded:(payments:Payment[],recoverable:boolean)=>void):Promise<void>;
  links(owner:string,drops:{drop:DropState;note:string;to?:string[]}[]):Promise<Omit<Payment,"hash">[]>;
  qr(url:string):Promise<string>;
  get(id:bigint):Promise<DropState>;
  owned(creator:string,offset:number):Promise<DropState[]>;
  clawback(id:bigint,creator:string):Promise<string>;
  openLink(d:DropState,fragment:string):Link;
  claim(d:DropState,link:Link,account:string,selfPaid?:boolean):Promise<string>;
  balances(account:string):Promise<[string,bigint][]>;
  activity(account:string):Promise<Activity[]>;
  send(account:string,asset:string,to:string,amount:bigint):Promise<string>;
}
export type Sponsor = (body:unknown,config:Config,key:string)=>Promise<{hash:string; created?:Account}>;
