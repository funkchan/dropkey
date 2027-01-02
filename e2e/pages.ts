// Checks the security headers on every page, then loads each one and uses the relay from it.
// BROWSER=webkit or BROWSER=firefox covers Safari's and Firefox's engines.
import {base,check,clean,issues,launch,open,record} from "./harness.ts";

// A claim page's title never contains the drop's id.
const titles:Record<string,string>={"/":"Handavi · Send money by link","/dashboard":"Dashboard · Handavi","/vault":"Your Claims · Handavi",
  "/claim/1":"Claim your drop · Handavi","/not-a-page":"Page not found · Handavi"};
for(const path of Object.keys(titles)){
  const [a,b]=await Promise.all([fetch(base+path),fetch(base+path)]);
  const html=await a.text(),header=(name:string)=>a.headers.get(name)??"";
  const policy=header("content-security-policy"),nonce=policy.match(/'nonce-([^']+)'/)?.[1];
  const scripts=html.match(/<script[^>]*>/g)??[];
  console.log(clean(path),a.status,scripts.length+" scripts");
  check(/script-src 'self' 'nonce-[^' ]+';/.test(policy)&&!/unsafe-eval|cloudflareinsights/.test(policy),path+" has a strict script policy");
  check(policy.includes("connect-src https://soroban-testnet.stellar.org https://horizon-testnet.stellar.org "+base+"/api/channels "+base+"/api/claims "+base+"/api/lookup/;"),path+" connects only to Stellar, the relays and the account lookup");
  check(/style-src 'self' 'nonce-[^' ]+';/.test(policy)&&policy.includes("font-src 'self';")&&!/unsafe-inline|googleapis|gstatic/.test(policy)&&!/ style="/.test(html),path+" has a strict style policy and its own fonts");
  check(nonce&&!b.headers.get("content-security-policy")?.includes(nonce),path+" gets a new nonce each time");
  check(scripts.length&&scripts.every(tag=>tag.includes('nonce="'+nonce+'"')||/src="\/_next\//.test(tag)),path+" has only its own scripts");
  check(header("cache-control").includes("no-transform")&&header("cache-control").includes("no-store"),path+" sends no-transform: "+header("cache-control"));
  check(header("referrer-policy")==="no-referrer",path+" sends no referrer");
  check(!/cloudflareinsights|cdn-cgi/.test(html),path+" has no Cloudflare analytics script");
  const title=html.match(/<title>([^<]*)/)?.[1];
  check(title===titles[path],path+" is titled "+title);
  check(header("x-content-type-options")==="nosniff",path+" sends nosniff");
  const tag=(name:string)=>[...html.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)"/g)].filter(m=>m[1]===name).map(m=>m[2]).join("|");
  const site="https://handavi.funkchan.net",card=site+"/brand/handavi-social-1200x630.png";
  const expected:Record<string,string>={"og:title":title??"","twitter:title":title??"","og:url":path==="/"||path==="/not-a-page"?site:site+path,
    "og:image":card,"twitter:image":card,"og:image:width":"1200","og:image:height":"630","twitter:card":"summary_large_image"};
  for(const [name,value] of Object.entries(expected))check(tag(name).replace(/\/$/,"")===value,path+" has "+name+": "+tag(name));
  check(tag("og:description").length>40&&tag("og:description")===tag("description")&&tag("twitter:description")===tag("description"),path+" has a description");
  check(tag("og:image:alt").startsWith("Handavi.")&&tag("twitter:image:alt")===tag("og:image:alt"),path+" describes its image");
  check(!/yield|quantum/i.test(html),path+" promises no yield or post-quantum vault");
}

for(const [path,width,height] of [["/brand/handavi-social-1200x630.png",1200,630],["/brand/handavi-social-1280x640.png",1280,640],["/wallets/xbull.png",0,0],["/wallets/other.png",0,0]] as const){
  const reply=await fetch(base+path),bytes=Buffer.from(await reply.arrayBuffer());
  check(reply.headers.get("x-content-type-options")==="nosniff"&&reply.headers.get("content-type")==="image/png",path+" is a PNG with nosniff");
  if(width)check(bytes.readUInt32BE(16)===width&&bytes.readUInt32BE(20)===height,path+" is "+width+" by "+height);
}
{
  const reply=await fetch(base+"/favicon.ico"),bytes=Buffer.from(await reply.arrayBuffer());
  check(reply.ok&&reply.headers.get("x-content-type-options")==="nosniff"&&/icon|ico/.test(reply.headers.get("content-type")??"")&&bytes.length>16,"/favicon.ico is a real icon with nosniff");
}

const browser=await launch();
try{
  const {context,page}=await open(browser);
  const sent=record(context);
  for(const path of ["/","/dashboard","/vault","/claim/1"]){
    await page.goto(base+path,{waitUntil:"networkidle"});
    check(await page.evaluate(()=>[...document.querySelectorAll("button,article,[role=alert]")].some(e=>Object.keys(e).some(k=>k.startsWith("__react")))),path+" starts up");
  }
  await page.goto(base,{waitUntil:"networkidle"});
  check(await page.evaluate(()=>document.fonts.ready.then(()=>[...document.fonts].filter(f=>f.status==="loaded").map(f=>f.family.replace(/"/g,"")))).then(f=>f.includes("Plus Jakarta Sans Variable")&&f.includes("JetBrains Mono Variable")),"both fonts load from this site");
  await page.getByLabel("Amount per recipient").fill("1");
  await page.getByLabel("Asset").selectOption("XLM");
  await page.getByRole("button",{name:/Fund/}).click();
  const row=page.getByRole("dialog",{name:"Choose a wallet"}).getByRole("button",{name:/Varial/});
  await row.waitFor({timeout:20000});
  const look=await row.evaluate(e=>({display:getComputedStyle(e).display,rules:document.querySelector<HTMLStyleElement>("style[data-library]")!.sheet!.cssRules.length,sheets:document.querySelectorAll("style").length}));
  check(look.display==="flex"&&look.rules>20&&look.sheets===1,"the wallet picker is styled through the nonce: "+JSON.stringify(look));
  await page.keyboard.press("Escape");
  await page.getByText("You cancelled the wallet request. Nothing was sent.").first().waitFor({timeout:5000});
  check(await page.locator(".stellar-wallets-kit").count()===0,"Escape closes the wallet picker");
  const hosts=[...new Set(sent.filter(r=>r.url.startsWith("http")).map(r=>new URL(r.url).host))];
  check(hosts.every(h=>h===new URL(base).host||h.endsWith(".stellar.org")),"pages contact only this site and Stellar: "+hosts);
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
