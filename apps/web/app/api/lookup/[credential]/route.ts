import {directory,limiter} from "../../../../lib/bindings";
import {config} from "../../../../lib/config";
import {lookupReply,validCredential} from "../../../../lib/lookup";

// Tells a new device which account its passkey opens. Credential IDs are public identifiers, and the
// passkey library checks the answer against Stellar and the passkey before it opens the account.
export async function GET(request:Request,{params}:{params:Promise<{credential:string}>}){
  const {credential}=await params;
  if(!config.wasm)return new Response(null,{status:503});
  if(!validCredential(credential))return new Response(null,{status:400});
  try{
    const entry=directory(credential);
    let account=await entry.get();
    if(!account){
      // Only accounts that were never stored need a search, so only those count towards the limit.
      if(!await limiter("lookup").allow(request.headers.get("cf-connecting-ip")??"local"))return new Response(null,{status:429});
      const {findAccount}=await import("../../../../../../integrations/sponsor.mjs");
      account=await findAccount(credential);
      if(account)await entry.put(account);
    }
    return Response.json(lookupReply(credential,config.wasm,account),{headers:{"Cache-Control":"no-store"}});
  }catch(e){
    console.error("Account lookup failed:",e instanceof Error?e.message:"unknown error");
    return new Response(null,{status:503});
  }
}
