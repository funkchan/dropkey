// Checks the security headers on every page, then loads each one and uses the relay from it.
// BROWSER=webkit or BROWSER=firefox covers Safari's and Firefox's engines.
import {base,check,clean,issues,launch,open,record} from "./harness.ts";

// A claim page's title never contains the drop's id.
const titles:Record<string,string>={"/":"Dropkey · Send money by link","/dashboard":"Dashboard · Dropkey","/vault":"Your Claims · Dropkey",
  "/claim/1":"Claim your drop · Dropkey","/not-a-page":"Page not found · Dropkey"};
for(const path of Object.keys(titles)){
  const [a,b]=await Promise.all([fetch(base+path),fetch(base+path)]);
  const html=await a.text(),header=(name:string)=>a.headers.get(name)??"";
  const policy=header("content-security-policy"),nonce=policy.match(/'nonce-([^']+)'/)?.[1];
  const scripts=html.match(/<script[^>]*>/g)??[];
  console.log(clean(path),a.status,scripts.length+" scripts");
  check(/script-src 'self' 'nonce-[^' ]+';/.test(policy)&&!/unsafe-eval|cloudflareinsights/.test(policy),path+" has a strict script policy");
  check(policy.includes("connect-src https://soroban-testnet.stellar.org https://horizon-testnet.stellar.org "+base+"/api/channels;"),path+" connects only to Stellar and the relay");
  check(nonce&&!b.headers.get("content-security-policy")?.includes(nonce),path+" gets a new nonce each time");
  check(scripts.length&&scripts.every(tag=>tag.includes('nonce="'+nonce+'"')||/src="\/_next\//.test(tag)),path+" has only its own scripts");
  check(header("cache-control").includes("no-transform")&&header("cache-control").includes("no-store"),path+" sends no-transform: "+header("cache-control"));
  check(header("referrer-policy")==="no-referrer",path+" sends no referrer");
  check(!/cloudflareinsights|cdn-cgi/.test(html),path+" has no Cloudflare analytics script");
  const title=html.match(/<title>([^<]*)/)?.[1];
  check(title===titles[path],path+" is titled "+title);
  check(html.includes('property="og:image" content="https://dropkey.funkchan.net/brand/dropkey-social-1280x640.png"')&&html.includes('name="twitter:card" content="summary_large_image"'),path+" has a social preview");
}

const browser=await launch();
try{
  const {context,page}=await open(browser);
  const sent=record(context);
  for(const path of ["/","/dashboard","/vault","/claim/1"]){
    await page.goto(base+path,{waitUntil:"networkidle"});
    check(await page.evaluate(()=>[...document.querySelectorAll("button,article,[role=alert]")].some(e=>Object.keys(e).some(k=>k.startsWith("__react")))),path+" starts up");
  }
  // An empty request is refused with 400. A missing or blank Origin header would give 403.
  check(await page.evaluate(()=>fetch("/api/channels",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.status))===400,"the relay accepts this browser's origin with no-referrer set");
  check(await page.evaluate(()=>fetch("/cdn-cgi/rum",{method:"POST",body:"{}"}).then(()=>false,()=>true)),"the page cannot report to Cloudflare analytics");
  check(!sent.some(r=>/cloudflareinsights/.test(r.url)),"no request to Cloudflare analytics");
  // Adds the script by hand, as if Cloudflare had ignored no-transform.
  check(await page.evaluate(()=>new Promise(done=>{
    document.addEventListener("securitypolicyviolation",e=>{if(e.blockedURI.includes("cloudflareinsights"))done(true);});
    const script=document.createElement("script");
    script.src="https://static.cloudflareinsights.com/beacon.min.js";
    document.head.append(script);
    setTimeout(()=>done(false),5000);
  })),"the browser refuses the analytics script if it is added anyway");
}finally{await browser.close();}
// The two blocked analytics attempts above are deliberate.
process.exitCode=issues.some(i=>i.startsWith("FAILED")&&!/cdn-cgi\/rum|static\.cloudflareinsights/.test(i))?1:0;
