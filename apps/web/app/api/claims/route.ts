import {logged,rejectRequest} from "../../../lib/relay-policy";
import {fees,limiter,visitor} from "../../../lib/bindings";
import {appOrigin} from "../../../lib/origin";
import {config} from "../../../lib/config";

// Pays the network fee for people who claim with an ordinary wallet. The passkey relay is /api/channels.
export async function POST(request:Request){
  const key=process.env.CHANNELS_API_KEY;
  if(!key||!config.vault)return new Response(null,{status:503});
  const rejection=rejectRequest(request,appOrigin(config.appUrl,request.url));
  if(rejection)return new Response(null,{status:rejection});
  // Counted before anything is checked, so refused and failed requests use up the allowance too.
  if(!await limiter("claim").allow(visitor(request),10))return new Response(null,{status:429});
  try{
    const {sponsorClaim}=await import("../../../../../integrations/server.mjs");
    const result=await sponsorClaim((await request.json())?.xdr,config,key,{
      admit:account=>limiter("claimant").allow(account,5),
      reserve:(hash,fee)=>fees().reserve(hash,fee)
    });
    if(typeof result==="string"){
      console.error("Wallet claim refused:",result);
      return new Response(null,{status:result==="repeated"?409:429});
    }
    return Response.json({success:true,hash:result.hash});
  }catch(e){
    const reason=logged(e);
    console.error("Wallet claim refused:",reason);
    return new Response(null,{status:reason==="expired"?410:400});
  }
}
