// Captures every screen and state, including the failures a judge could hit.
import {writeFileSync} from "node:fs";
import type {Page} from "playwright";
import {Keypair,createArgs,prepared,server,submit} from "../integrations/chain.ts";
import {authenticator,base,check,issues,launch,open,redact,shoot,shots,vaultId} from "./harness.ts";

const {vault,tokens}=vaultId;
const key=Keypair.random(),poor=Keypair.random();
await Promise.all([key,poor].map(k=>server.requestAirdrop(k.publicKey())));
async function drop(occasion:number,xlm:bigint,slots:number,seconds:number,note=""){
  const link=Keypair.random();
  const tx=await prepared(key.publicKey(),vault,"create",createArgs(key.publicKey(),{occasion,asset:tokens.XLM,amount:xlm*10000000n,slots,
    expires:BigInt(Math.floor(Date.now()/1000)+seconds)*1000n,note},link));
  tx.sign(key);
  const {value}=await submit(tx);
  return {id:String(value),url:base+"/claim/"+value+"#"+link.secret()+(note?"."+encodeURIComponent(note):"")};
}
const browser=await launch();
const said=async(page:Page)=>(await page.locator('[role=status],[role=alert]').allInnerTexts()).join(" ").trim();
async function step(name:string,fn:()=>Promise<void>){
  try{await fn();}catch(e){
    check(false,name+": "+(e as Error).message.split("\n")[0]);
    console.log(await browser.contexts().at(-1)?.pages()[0]?.locator("body").innerText().then(t=>t.replace(/S[A-Z2-7]{55}/g,"[secret]").slice(0,900)).catch(()=>""));
  }
}
const messages:Record<string,string>={};
async function capture(page:Page,name:string){
  messages[name]=await said(page);
  console.log("  ·",name,messages[name]?"→ "+messages[name].slice(0,300):"");
  await shoot(page,name);
}
const settled=(page:Page)=>page.waitForFunction(()=>{
  const text=document.querySelector('[role=status]')?.textContent??"";
  return text!==""&&!/^(Waiting|Confirm)/.test(text);
},undefined,{timeout:90000});

try{
  console.log("Planner");
  await step("planner",async()=>{
    const {page}=await open(browser);
    await page.goto(base,{waitUntil:"networkidle"});
    await capture(page,"01-planner-empty");
    await page.getByLabel("Amount per recipient").fill("12.345678901");
    await capture(page,"01-planner-invalid-amount");
    for(const [name,label,amount,text] of [["cash","Cash Link","25","Lunch is on me"],["giveaway","Giveaway / Drop","5","Launch week giveaway"],["bounty","Bounty / Reward","250","Fix the login bug"]]){
      await page.getByRole("button",{name:label}).click();
      await page.getByLabel("Amount per recipient").fill(amount);
      await page.locator("input[maxlength]").fill(text);
      await capture(page,"01-planner-filled-"+name);
    }
    await page.getByRole("button",{name:"Payouts & Refunds"}).click();
    await capture(page,"06-payouts-empty");
    await page.getByLabel(/one per line/).fill(["GNOTANADDRESS, 5",key.publicKey()+", 0",poor.publicKey()+", 12",poor.publicKey()+", 3"].join("\n"));
    check(await page.getByRole("button",{name:/^Fund/}).isDisabled(),"a payout list with errors cannot be funded");
    await capture(page,"06-payouts-invalid");
  });
  await step("wallet rejected",async()=>{
    const {page}=await open(browser,{wallet:{key,reject:true}});
    await page.goto(base,{waitUntil:"networkidle"});
    await page.getByLabel("Amount per recipient").fill("1");
    await page.getByLabel("Asset").selectOption("XLM");
    await page.getByRole("button",{name:/Fund/}).click();
    await page.getByText("Varial",{exact:true}).first().click();
    await settled(page);
    await capture(page,"05-planner-error-wallet-rejected");
  });
  await step("insufficient balance",async()=>{
    const {page}=await open(browser,{wallet:{key:poor}});
    await page.goto(base,{waitUntil:"networkidle"});
    await page.getByLabel("Amount per recipient").fill("999999");
    await page.getByLabel("Asset").selectOption("XLM");
    await page.getByRole("button",{name:/Fund/}).click();
    await page.getByText("Varial",{exact:true}).first().click();
    await settled(page);
    await capture(page,"05-planner-error-insufficient-balance");
  });

  console.log("Claim");
  const expiring=await drop(0,2n,1,50);
  const giveaway=await drop(2,5n,3,172800,"Launch week giveaway");
  const payout=await drop(1,12n,10,2592000,"INV-2026-0412");
  const bounty=await drop(3,20n,1,1209600,"Fix the login bug");
  const single=await drop(0,1n,1,604800);
  const lost=await drop(0,1n,1,604800);
  const interrupted=await drop(0,1n,1,604800);
  await step("claim themes",async()=>{
    const {page}=await open(browser);
    for(const [name,d] of Object.entries({payouts:payout,giveaway,bounty})){
      await page.goto(d.url);await page.reload();
      await page.getByRole("button",{name:/^Claim .*Passkey/}).waitFor({timeout:30000});
      await capture(page,"10-claim-ready-"+name);
    }
  });
  await step("claim errors",async()=>{
    const {page}=await open(browser);
    let release=()=>{};
    const gate=new Promise<void>(r=>{release=r;});
    await page.route("https://soroban-testnet.stellar.org/**",async route=>{await gate;await route.continue().catch(()=>{});});
    await page.goto(single.url);
    await capture(page,"13-claim-loading");
    release();await page.unroute("https://soroban-testnet.stellar.org/**");
    for(const [name,path] of [["invalid-id","/claim/abc"],["not-found","/claim/99999999"]]){
      await page.goto(base+path);
      await page.locator('p[role=alert]').waitFor({timeout:30000});
      await capture(page,"14-claim-error-"+name);
    }
    await page.goto(single.url.split("#")[0]);
    await page.locator('p[role=alert]').waitFor({timeout:30000});
    await capture(page,"14-claim-error-incomplete-link");
  });
  await step("wrong key",async()=>{
    const {context,page}=await open(browser);
    const device=await authenticator(context,page);
    await page.goto(single.url.split("#")[0]+"#"+Keypair.random().secret());
    await page.locator('p[role=alert]').waitFor({timeout:30000});
    check(await page.getByRole("button",{name:/Passkey/i}).count()===0,"a wrong link offers no claim button");
    await capture(page,"14-claim-error-wrong-link");
    check((await device.credentials()).length===0,"a wrong link is rejected before a passkey is created");
  });
  await step("sponsorship off",async()=>{
    const {page}=await open(browser);
    await page.route("**/api/channels",r=>r.fulfill({json:{enabled:false}}));
    await page.goto(single.url);
    await page.getByText(/sponsorship unavailable/i).waitFor({timeout:30000});
    await capture(page,"14-claim-error-sponsorship-off");
  });
  await step("passkey cancelled",async()=>{
    const {context,page}=await open(browser);
    const device=await authenticator(context,page);
    await device.verify(false);
    await page.goto(single.url);
    await page.getByRole("button",{name:/^Claim .*Passkey/}).click();
    await settled(page);
    await capture(page,"14-claim-passkey-cancelled");
  });
  await step("relay failure",async()=>{
    const {context,page}=await open(browser);
    const device=await authenticator(context,page);
    await page.route("**/api/channels",r=>r.request().method()==="POST"?r.fulfill({status:400,json:{success:false,error:"Sponsorship rejected"}}):r.continue());
    await page.goto(interrupted.url);
    await page.getByRole("button",{name:/^Claim .*Passkey/}).click();
    await settled(page);
    await capture(page,"14-claim-error-relay");
    check((await device.credentials()).length===1,"a failed wallet setup leaves one passkey");
    await page.unroute("**/api/channels");
    await page.getByRole("button",{name:/^Claim .*Passkey/}).click();
    await page.getByRole("heading",{name:/claimed/}).waitFor({timeout:120000});
    check((await device.credentials()).length===1,"the retry finished setup with the same passkey");
  });
  await step("lost replies",async()=>{
    const {context,page}=await open(browser);
    const device=await authenticator(context,page);
    // Both transactions really happen. The page only sees a failed reply.
    await page.route("**/api/channels",async r=>{
      if(r.request().method()!=="POST")return r.continue();
      await r.fetch({timeout:90000});
      await page.waitForTimeout(6000);
      return r.fulfill({status:400,json:{success:false}});
    });
    await page.goto(lost.url);
    await page.getByRole("button",{name:/^Claim .*Passkey/}).click();
    await page.getByRole("heading",{name:/claimed/}).waitFor({timeout:180000});
    check((await device.credentials()).length===1,"a claim completes with one passkey when both sponsor replies are lost");
  });
  await step("giveaway claim, repeat, filled, re-drop",async()=>{
    const {context,page}=await open(browser);
    await authenticator(context,page);
    await page.goto(giveaway.url);
    const claim=page.getByRole("button",{name:/^Claim .*Passkey/});
    await claim.click();
    await page.getByRole("heading",{name:/Claimed/i}).waitFor({timeout:120000});
    await capture(page,"12-claim-receipt-giveaway");
    await page.goto("about:blank");await page.goto(giveaway.url);
    await claim.click();
    await settled(page);
    await capture(page,"14-claim-error-already-claimed");
    await page.goto("about:blank");await page.goto(single.url);
    await claim.click();
    await page.getByRole("heading",{name:/Claimed/i}).waitFor({timeout:120000});
    await page.goto("about:blank");await page.goto(single.url);
    await page.getByText(/Filled|All .*claimed|already been claimed/i).waitFor({timeout:30000});
    await capture(page,"15-claim-filled");
    await page.goto(base+"/vault",{waitUntil:"networkidle"});
    await page.getByLabel("Amount").fill("1");
    await page.getByLabel("Stellar destination").fill("GNOTANADDRESS");
    await page.getByRole("button",{name:/Send/}).click();
    await settled(page);
    await capture(page,"24-vault-error-bad-address");
    await page.getByLabel("Stellar destination").fill("");
    await page.getByRole("button",{name:/Re-Drop/}).click();
    await page.getByText("Drop funded").waitFor({timeout:90000});
    await redact(page,await page.locator('a[href*="/claim/"]').first().getAttribute("href")??"");
    await capture(page,"23-vault-redropped");
    await page.goto(base+"/dashboard",{waitUntil:"networkidle"});
    await page.getByRole("button",{name:/passkey/i}).click();
    await page.getByText(/Drop #/).first().waitFor({timeout:30000});
    await capture(page,"33-dashboard-passkey-redrops");
  });
  await step("expired",async()=>{
    const {page}=await open(browser);
    await page.goto(expiring.url);
    await page.getByText(/Expired/).waitFor({timeout:90000});
    await capture(page,"15-claim-expired");
  });

  console.log("Vault and dashboard");
  await step("vault signed out",async()=>{
    const {context,page}=await open(browser);
    await authenticator(context,page);
    await page.goto(base+"/vault",{waitUntil:"networkidle"});
    await page.getByRole("button",{name:/Sign in/}).waitFor();
    await page.waitForTimeout(1500);
    await capture(page,"20-vault-signed-out");
    await page.getByRole("button",{name:/Sign in/}).click();
    await settled(page);
    await capture(page,"20-vault-error-no-passkey");
  });
  await step("dashboard empty",async()=>{
    const {page}=await open(browser,{wallet:{key:poor}});
    await page.goto(base+"/dashboard",{waitUntil:"networkidle"});
    await capture(page,"30-dashboard-disconnected");
    await page.getByRole("button",{name:/Connect/}).click();
    await page.getByText("Varial",{exact:true}).first().click();
    await page.getByText(/No drops/).waitFor({timeout:30000});
    await capture(page,"31-dashboard-empty");
  });
  await step("dashboard clawback",async()=>{
    const {page}=await open(browser,{wallet:{key}});
    await page.goto(base+"/dashboard",{waitUntil:"networkidle"});
    await page.getByRole("button",{name:/Connect/}).click();
    await page.getByText("Varial",{exact:true}).first().click();
    const back=page.getByRole("button",{name:/Claw back/}).first();
    await back.waitFor({timeout:60000});
    await capture(page,"32-dashboard-drops-clawback-ready");
    await back.click();
    await page.getByText(/returned/i).first().waitFor({timeout:90000});
    await capture(page,"34-dashboard-clawed-back");
  });
}finally{await browser.close();}
writeFileSync(new URL("./states-result.json",import.meta.url),JSON.stringify({issues,messages,shots},null,2));
console.log("issues",issues);
process.exitCode=issues.some(i=>i.startsWith("FAILED"))?1:0;
