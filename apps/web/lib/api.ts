export type Config = {
  vault:string; tokens: Record<string,string>; wasm:string; verifier:string; appUrl:string;
};
export type DropState = {
  id:bigint; creator:string; remaining:number; units:bigint; status:string[];
  terms:{occasion:number; asset:string; per_slot:bigint; slots:number; expires_ms:bigint; metadata_hash:Uint8Array; link_key?:Uint8Array; code_hash?:Uint8Array};
};
export type Draft = {occasion:number; asset:string; amount:bigint; slots:number; expires:bigint; note:string};
export type Receipt = {hash:string; url:string; qr:string};
export type Activity = {hash:string; id:bigint; paid:bigint; asset:string};
export interface Chain {
  wallet():Promise<string>;
  passkey(mode:"new"|"connect"|"restore"):Promise<string>;
  fund(draft:Draft,account?:string):Promise<Receipt>;
  get(id:bigint):Promise<DropState>;
  owned(creator:string,offset:number):Promise<DropState[]>;
  clawback(id:bigint,creator:string):Promise<string>;
  openLink(d:DropState,fragment:string):{seed:string;note:string};
  claim(d:DropState,seed:string,account:string):Promise<string>;
  balances(account:string):Promise<[string,bigint][]>;
  activity(account:string):Promise<Activity[]>;
  send(account:string,asset:string,to:string,amount:bigint):Promise<string>;
}
export type Sponsor = (body:unknown,config:Config,key:string)=>Promise<string>;
