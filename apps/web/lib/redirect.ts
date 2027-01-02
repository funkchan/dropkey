// Old claim links keep working: same path and query, and the browser keeps the hash.
export function oldHostRedirect(request:Request){
  const url=new URL(request.url);
  if(url.hostname!=="dropkey.funkchan.net")return;
  url.hostname="handavi.funkchan.net";
  url.protocol="https:";
  return Response.redirect(url,301);
}
