// Full lifecycle in Chromium against the deployed testnet vault. Every transaction is real.
import {writeFileSync} from "node:fs";
import type {Page} from "playwright";
import {Keypair,addr,expert,read,server} from "../integrations/chain.ts";
import {authenticator,base,buy,check,clean,decode,issues,launch,open,record,redact,shoot,shots,vaultId} from "./harness.ts";

const {vault,tokens}=vaultId;
const asset=process.env.ASSET||"XLM";
const token=tokens[asset];
const prefix=asset==="XLM"?"":asset.toLowerCase()+"-";
// Testnet has very little EURC for sale, so that run uses smaller amounts.
const [given,sent,again]=asset==="EURC"?[0.5,0.2,0.1]:[2.5,1,0.5];
const units=(n:number)=>BigInt(Math.round(n*1e7));
const creator=Keypair.random();
await server.requestAirdrop(creator.publicKey());
if(asset!=="XLM")await buy(creator,asset,String(given));
const browser=await launch();
const stored=(page:Page)=>page.evaluate(async()=>{
  const found:unknown[]=[document.cookie,{...localStorage},{...sessionStorage}];
  const plain=(value:unknown)=>JSON.stringify(value,(_,v)=>typeof v==="bigint"?String(v):v);
  for(const {name} of await indexedDB.databases()){
    const db=await new Promise<IDBDatabase>((ok,no)=>{const r=indexedDB.open(name!);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
    for(const table of db.objectStoreNames)found.push(await new Promise(ok=>{const r=db.transaction(table).objectStore(table).getAll();r.onsuccess=()=>ok(r.result);}));
    db.close();
  }
  return plain(found);
});
const results:Record<string,unknown>={vault,creator:creator.publicKey()};
try{
  console.log("Planner and funding");
  const maker=await open(browser,{wallet:{key:creator}});
  const p=maker.page;
  await p.goto(base,{waitUntil:"networkidle"});
  await p.getByLabel("Amount per recipient").fill(String(given));
  await p.getByLabel("Asset").selectOption(asset);
  await p.getByLabel("Personal note").fill("Lunch is on me");
  await p.getByRole("button",{name:/Fund/}).click();
  const option=p.getByText("Varial",{exact:true}).first();
  await option.waitFor({timeout:20000});
  await shoot(p,prefix+"02-planner-wallet-picker");
  await option.click();
  await p.locator("button.primary").getByText(/^Confirm/).waitFor({timeout:5000}).catch(()=>{});
  await shoot(p,prefix+"03-planner-funding");
  await p.getByText("Drop funded").waitFor({timeout:90000});
  const link=await p.locator('a[href*="/claim/"]').first().getAttribute("href")??"";
  const qr=await p.locator('img[src^="data:"]').getAttribute("src")??"";
  check(/\/claim\/\d+#S[A-Z2-7]{55}\.Lunch%20is%20on%20me$/.test(link),"claim link has a drop id, private key and note in the fragment");
  check(link.startsWith(base+"/claim/"),"claim link uses "+base);
  check(decode(qr)===link,"QR decodes to the same claim link");
  await p.getByRole("button",{name:/Copy/}).click();
  await p.locator("[aria-live=polite]").getByText("Copied",{exact:true}).waitFor({state:"attached",timeout:3000});
  check(await p.evaluate(()=>navigator.clipboard.readText())===link,"copy button copies the link and announces it");
  const [saved]=await Promise.all([p.waitForEvent("download"),p.getByRole("link",{name:"Download QR"}).click()]);
  check(saved.suggestedFilename()==="handavi-qr.png","the QR code downloads without the claim id in its name");
  const createHash=(await p.locator('a[href*="stellar.expert"]').first().getAttribute("href")??"").split("/").pop()!;
  await redact(p,link);
  await shoot(p,prefix+"04-share-success");

  console.log("Claim with passkey");
  const taker=await open(browser);
  const q=taker.page;
  const requests=record(taker.context);
  const device=await authenticator(taker.context,q);
  const relayed:string[]=[];
  q.on("response",async r=>{
    if(r.url().endsWith("/api/channels")&&r.request().method()==="POST")relayed.push(r.status()+" "+await r.text().catch(()=>""));
  });
  await q.goto(link,{waitUntil:"networkidle"});
  const claim=q.getByRole("button",{name:/^Claim .*Passkey/});
  await claim.waitFor({timeout:30000});
  check(await q.getByText("Lunch is on me").isVisible(),"recipient sees the sender's note");
  await shoot(q,prefix+"10-claim-ready-cash");
  const width=(await claim.boundingBox())!;
  await q.evaluate(()=>{
    const seen:string[]=(window as unknown as {seen:string[]}).seen=[];
    new MutationObserver(()=>{const text=document.querySelector("[role=status]")?.textContent;if(text&&text!==seen.at(-1))seen.push(text);}).observe(document.body,{subtree:true,childList:true,characterData:true});
  });
  await claim.click();
  await q.locator("button[aria-busy=true]").getByText("Confirming on Stellar…").waitFor({timeout:20000});
  const during=(await q.locator("button[aria-busy=true]").boundingBox())!;
  check(during.width===width.width&&during.height===width.height,"the claim button keeps its size while it shows progress");
  await shoot(q,prefix+"11-claim-confirming");
  await q.getByRole("heading",{name:given.toFixed(2)+" "+asset+" claimed"}).waitFor({timeout:120000});
  const seen=await q.evaluate(()=>(window as unknown as {seen:string[]}).seen);
  check(seen[0]==="Confirm with Passkey…"&&seen[1]==="Confirming on Stellar…","progress is announced: "+[...new Set(seen)].join(" "));
  await shoot(q,prefix+"12-claim-receipt");
  const receipt=await q.locator('a[href*="stellar.expert"]').first().getAttribute("href")??"";
  const claimHash=receipt.split("/").pop()!;
  check(receipt===expert(claimHash),"receipt links to Stellar Expert testnet");
  check((await device.credentials()).length===1,"one resident passkey registered");
  check(relayed.length===2&&relayed.every(r=>r.startsWith("200")),"wallet deploy and claim both went through /api/channels: "+relayed.map(r=>r.slice(0,3)));
  check(!q.url().includes("#"),"secret fragment removed from the address bar");

  console.log("Link key and third parties");
  const secret=link.split("#")[1].split(".")[0];
  check(requests.length>10&&!requests.some(r=>r.text.includes(secret)),"no request carries the link's private key in its URL, headers or body ("+requests.length+" requests)");
  check(!(await stored(q)).includes(secret),"the private key is not in cookies, local storage, session storage or IndexedDB");
  check(!requests.some(r=>/cloudflareinsights|\/cdn-cgi\//.test(r.url)),"no request to Cloudflare analytics");
  results.hosts=[...new Set(requests.filter(r=>r.url.startsWith("http")).map(r=>new URL(r.url).host))].sort();
  console.log("  hosts contacted:",results.hosts);

  console.log("On-chain verification");
  const tx=await server.getTransaction(claimHash);
  if(tx.status!=="SUCCESS")throw Error("Claim is "+tx.status);
  const horizon=await (await fetch("https://horizon-testnet.stellar.org/transactions/"+claimHash)).json();
  const events=await server.getEvents({startLedger:tx.ledger,limit:50,filters:[{type:"contract",contractIds:[vault]}]});
  const {scValToNative}=await import("../integrations/chain.ts");
  const event=events.events.find(e=>e.txHash===claimHash)!;
  const claimant=String(scValToNative(event.topic[2]));
  const balance=await read(token,"balance",addr(claimant));
  results.claim={createHash,claimHash,claimant,source:horizon.source_account,feeAccount:horizon.fee_account,
    feeCharged:horizon.fee_charged,balance:String(balance),ledger:tx.ledger};
  console.log(results.claim);
  check(claimant.startsWith("C"),"claimant is a passkey smart account");
  check(horizon.fee_account!==claimant&&horizon.fee_account!==creator.publicKey(),"fee paid by a third-party account, not claimer or creator");
  check(balance===units(given),"claimer received exactly "+given+" "+asset+" with nothing deducted");
  const expertPage=await fetch(receipt);
  check(expertPage.ok,"Stellar Expert receipt responds "+expertPage.status);

  console.log("Vault");
  await q.goto(base+"/vault",{waitUntil:"networkidle"});
  await q.locator(`code[title="${claimant}"]`).waitFor({timeout:30000});
  await q.locator(".activity").first().waitFor({timeout:20000}).catch(()=>{});
  check(await q.locator(".activity").count()===1,"the new claim is listed under Recent claims");
  await shoot(q,prefix+"21-vault-signed-in");
  await q.getByLabel("Asset").selectOption(asset);
  await q.getByLabel("Amount").fill(String(sent));
  await q.getByLabel("Stellar destination").fill(creator.publicKey());
  await q.getByRole("button",{name:"Send to Stellar"}).click();
  const question=q.getByRole("group",{name:"Confirm"});
  check((await question.innerText()).startsWith("Send "+sent.toFixed(2)+" "+asset+" to "+creator.publicKey().slice(0,4)+"…"+creator.publicKey().slice(-4)+"? This can’t be undone."),"the vault asks before it sends");
  await shoot(q,prefix+"21-vault-confirm-send");
  await question.getByRole("button",{name:/^Send/}).click();
  await q.locator('#redrop a[href*="stellar.expert"]').waitFor({timeout:90000});
  await shoot(q,prefix+"22-vault-sent");
  check(await read(token,"balance",addr(claimant))===units(given)-units(sent),"sponsored send moved exactly "+sent+" "+asset);
  await q.getByLabel("Amount").fill(String(again));
  await q.getByRole("button",{name:/Re-Drop/}).click();
  await q.getByRole("button",{name:"Create link"}).click();
  await q.getByText("Drop funded").waitFor({timeout:90000});
  const relink=await q.locator('a[href*="/claim/"]').first().getAttribute("href")??"";
  check(relink.startsWith(base+"/claim/")&&decode(await q.locator('img[src^="data:"]').getAttribute("src")??"")===relink,"re-drop link and QR use "+base);
  await redact(q,relink);
  await shoot(q,prefix+"23-vault-redropped");
  check(await read(token,"balance",addr(claimant))===units(given)-units(sent)-units(again),"sponsored re-drop escrowed exactly "+again+" "+asset);
}catch(e){
  check(false,"flow completed: "+(e as Error).message.split("\n")[0]);
  for(const [i,page] of browser.contexts().flatMap(c=>c.pages()).entries())
    console.log("page",i,await page.locator("body").innerText().then(t=>clean(t).slice(0,700)).catch(()=>""));
}finally{await browser.close();}
writeFileSync(new URL("./"+prefix+"flow-result.json",import.meta.url),JSON.stringify({results,issues,shots},null,2));
console.log("issues",issues);
process.exitCode=issues.some(i=>i.startsWith("FAILED"))?1:0;
