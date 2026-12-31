import {logged,rejectRequest} from "../../../../lib/relay-policy";
import {challenges,directory,limiter,visitor} from "../../../../lib/bindings";
import {appOrigin} from "../../../../lib/origin";
import {config} from "../../../../lib/config";

// Tells a new device how its passkey's account was created. It answers only a passkey that has just signed
// this server's challenge. The answer allows nothing by itself: the account checks every signature on-chain.
export async function POST(request:Request){
  const origin=appOrigin(config.appUrl,request.url);
  const rejection=rejectRequest(request,origin);
  if(rejection)return new Response(null,{status:rejection});
  if(!config.wasm||!config.verifier)return new Response(null,{status:503});
  if(!await limiter("lookup").allow(visitor(request)))return new Response(null,{status:429});
  try{
    const {challenge,response}=await request.json()??{};
    // Used up before anything else is checked, so a failed attempt needs a new challenge.
    if(typeof challenge!=="string"||!await challenges().redeem(challenge))return new Response(null,{status:403});
    const {findAccount,provenAccount}=await import("../../../../../../integrations/server.mjs");
    const contract=await provenAccount(response,challenge,origin,config);
    if(!contract)return new Response(null,{status:403});
    const entry=directory(contract);
    let account=await entry.get();
    if(!account){
      account=await findAccount(contract);
      if(account)await entry.put(account);
    }
    return account?Response.json(account,{headers:{"Cache-Control":"no-store"}}):new Response(null,{status:404});
  }catch(e){
    console.error("Account lookup failed:",logged(e));
    return new Response(null,{status:503});
  }
}
