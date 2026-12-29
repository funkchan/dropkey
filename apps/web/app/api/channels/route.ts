import {logged,rejectRequest} from "../../../lib/relay-policy";
import {directory,limiter,visitor} from "../../../lib/bindings";
import {appOrigin} from "../../../lib/origin";
import {config} from "../../../lib/config";

export function GET(){
  return Response.json({enabled:!!(config.vault&&config.wasm&&config.verifier&&process.env.CHANNELS_API_KEY)},
    {headers:{"Cache-Control":"no-store"}});
}
export async function POST(request:Request){
  const key=process.env.CHANNELS_API_KEY;
  if(!key||!config.vault)return new Response(null,{status:503});
  const rejection=rejectRequest(request,appOrigin(config.appUrl,request.url));
  if(rejection)return new Response(null,{status:rejection});
  if(!await limiter("all").allow(visitor(request)))return new Response(null,{status:429});
  try{
    const {sponsor}=await import("../../../../../integrations/server.mjs");
    const {hash,created}=await sponsor(await request.json(),config,key);
    // Only an account this relay just paid to create is recorded, under its own address.
    if(created)await Promise.resolve(directory(created.contract).put(created)).catch(()=>console.error("Account not remembered"));
    return Response.json({success:true,hash});
  }catch(e){
    console.error("Sponsorship rejected:",logged(e));
    return Response.json({success:false,error:"Sponsorship rejected"},{status:400});
  }
}
