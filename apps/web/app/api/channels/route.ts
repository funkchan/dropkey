import {getCloudflareContext} from "@opennextjs/cloudflare";
import {rejectRequest} from "../../../lib/relay-policy";
import {localLimits,withinLimits,type Limits} from "../../../lib/relay-limit";
import {appOrigin} from "../../../lib/origin";
import {config} from "../../../lib/config";

const memory=localLimits();
function limits():Limits{
  let env:unknown;
  try{env=getCloudflareContext().env;}catch{return memory;}
  return env as Limits;
}

export function GET(){
  return Response.json({enabled:!!(config.vault&&config.wasm&&config.verifier&&process.env.CHANNELS_API_KEY)},
    {headers:{"Cache-Control":"no-store"}});
}
export async function POST(request:Request){
  const key=process.env.CHANNELS_API_KEY;
  if(!key||!config.vault)return new Response(null,{status:503});
  const rejection=rejectRequest(request,appOrigin(config.appUrl,request.url));
  if(rejection)return new Response(null,{status:rejection});
  if(!await withinLimits(limits(),request.headers.get("cf-connecting-ip")??"local"))return new Response(null,{status:429});
  try{
    const {sponsor}=await import("../../../../../integrations/sponsor.mjs");
    const hash=await sponsor(await request.json(),config,key);
    return Response.json({success:true,hash});
  }catch(e){
    console.error("Sponsorship rejected:",e instanceof Error?e.message:"unknown error");
    return Response.json({success:false,error:"Sponsorship rejected"},{status:400});
  }
}
