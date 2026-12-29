import {NextResponse,type NextRequest} from "next/server";
import {config as app} from "./lib/config";
import {appOrigin} from "./lib/origin";
import {pageHeaders} from "./lib/page-policy";

// Next reads the nonce from the request's policy and puts it on its own inline scripts.
export function middleware(request:NextRequest){
  const page=pageHeaders(btoa(crypto.randomUUID()),appOrigin(app.appUrl,request.url));
  const headers=new Headers(request.headers);
  headers.set("Content-Security-Policy",page["Content-Security-Policy"]);
  const response=NextResponse.next({request:{headers}});
  for(const [name,value] of Object.entries(page))response.headers.set(name,value);
  return response;
}
// Everything except the API and static files is a page, including "not found".
export const config={matcher:"/((?!api/|_next/static/|brand/|wallets/|stellar\\.mjs$).*)"};
