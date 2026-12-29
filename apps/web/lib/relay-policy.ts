// Why a request was refused. Only these fixed texts are logged, never anything from the request itself.
export type Reason="malformed request"|"unsupported credentials"|"unsupported call"|"account deployment not allowed"|"wrong verifier"|
  "call not allowed"|"not the creator"|"not the caller"|"not a passkey account"|"unexpected nested call"|"no transaction hash"|
  "not signed by the claimant"|"not a single claim"|"pays someone else"|"unexpected authorization"|"not prepared"|"fee too high"|
  "expired"|"open too long"|"would fail";
export class Refusal extends Error{
  constructor(reason:Reason){super(reason);this.name="Refusal";}
}
export const logged=(e:unknown)=>e instanceof Error&&e.name==="Refusal"?e.message:"upstream error";

export function rejectRequest(request:Request,origin:string):number|null {
  if(request.headers.get("origin")!==origin||
     request.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return 403;
  const size=Number(request.headers.get("content-length"));
  return Number.isSafeInteger(size)&&size>0&&size<=32768?null:413;
}

export function allowedInvocation(vault:string,tokens:string[],target:string,name:string,count:number){
  if(!vault||!target)return false;
  if(target===vault)return (name==="claim"&&count===4)||((name==="create"||name==="clawback")&&count===2);
  return tokens.includes(target)&&name==="transfer"&&count===3;
}

// V2 (Protocol 27) binds the signer address into the signed payload. Passkey accounts use it.
// Source-account and delegated credentials stay rejected.
const signed=["sorobanCredentialsAddress","sorobanCredentialsAddressV2"] as const;
export function addressCredential<T extends {type:string}>(credentials:T):credentials is Extract<T,{type:typeof signed[number]}>{
  return (signed as readonly string[]).includes(credentials.type);
}
