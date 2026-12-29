export function rejectRequest(request:Request):number|null {
  if(request.headers.get("origin")!==new URL(request.url).origin||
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
