import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {rejectRequest} from "../../../lib/relay-policy";
import {config} from "../../../lib/config";
import type {Sponsor} from "../../../lib/api";

export const runtime="nodejs";
export function GET(){
  return Response.json({enabled:!!(config.vault&&config.wasm&&config.verifier&&process.env.CHANNELS_API_KEY)},
    {headers:{"Cache-Control":"no-store"}});
}
let windowStart=0, used=0;
export async function POST(request:Request){
  const key=process.env.CHANNELS_API_KEY;
  if(!key||!config.vault)return new Response(null,{status:503});
  const rejection=rejectRequest(request);
  if(rejection)return new Response(null,{status:rejection});
  if(Date.now()-windowStart>60000){windowStart=Date.now();used=0;}
  if(++used>60)return new Response(null,{status:429});
  try{
    const path=pathToFileURL(resolve(process.cwd(),"../../integrations/sponsor.mjs")).href;
    const {sponsor}:{sponsor:Sponsor}=await import(/* webpackIgnore: true */ path);
    const hash=await sponsor(await request.json(),config,key);
    return Response.json({success:true,hash});
  }catch(e){
    console.error("Sponsorship rejected:",e instanceof Error?e.message:"unknown error");
    return Response.json({success:false,error:"Sponsorship rejected"},{status:400});
  }
}
