import {rejectRequest} from "../../../../lib/relay-policy";
import {challenges,limiter,visitor} from "../../../../lib/bindings";
import {appOrigin} from "../../../../lib/origin";
import {config} from "../../../../lib/config";

// The random value a passkey signs before /api/lookup/account answers. It works once, for two minutes.
export async function POST(request:Request){
  const rejection=rejectRequest(request,appOrigin(config.appUrl,request.url));
  if(rejection)return new Response(null,{status:rejection});
  if(!await limiter("challenge").allow(visitor(request)))return new Response(null,{status:429});
  return Response.json({challenge:await challenges().issue()},{headers:{"Cache-Control":"no-store"}});
}
