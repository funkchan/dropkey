// A passkey on a new device, links shown again, large payouts and wallets that cannot sign messages.
import {readFileSync,writeFileSync} from "node:fs";
import type {Page} from "playwright";
import {Keypair,addr,claimArgs,createArgs,draftTerms,hash,prepared,read,server,simulate,submit,u64} from "../integrations/chain.ts";
import {linkKey,linkMessage} from "../integrations/keys.ts";
import {authenticator,base,check,clean,issues,launch,open,record,redact,shoot,shots,vaultId} from "./harness.ts";

const {vault,tokens}=vaultId;
const sender=Keypair.random(),mute=Keypair.random();
await Promise.all([sender,mute].map(k=>server.requestAirdrop(k.publicKey())));
const balance=(who:string)=>read(tokens.XLM,"balance",addr(who)) as Promise<bigint>;
const pick=(page:Page)=>page.getByText("Varial",{exact:true}).first().click();
const linkOn=async(page:Page)=>await page.locator('a[href*="/claim/"]').first().getAttribute("href")??"";
const copied=(page:Page)=>page.evaluate(()=>navigator.clipboard.readText());
const browser=await launch();
const step=async(name:string,run:()=>Promise<void>)=>{
  console.log(name);
  try{await run();}
  catch(e){
    check(false,name+": "+(e as Error).message.split("\n")[0]);
    for(const page of browser.contexts().flatMap(c=>c.pages()))console.log("   ",clean(await page.locator("body").innerText().catch(()=>"")).slice(0,500).replace(/\n+/g," | "));
  }
  await Promise.all(browser.contexts().map(c=>c.close()));
};
async function fund(page:Page,amount:string,note=""){
  await page.goto(base,{waitUntil:"networkidle"});
  await page.getByLabel("Amount per recipient").fill(amount);
  await page.getByLabel("Asset").selectOption("XLM");
  if(note)await page.getByLabel("Personal note").fill(note);
  await page.getByRole("button",{name:/Fund/}).click();
  await pick(page);
  await page.getByText("Drop funded").waitFor({timeout:90000});
  return linkOn(page);
}
// A wallet chosen earlier in the same tab opens its dashboard without being asked again.
async function dashboard(page:Page,known=true){
  await page.goto(base+"/dashboard",{waitUntil:"networkidle"});
  if(!known){await page.getByRole("button",{name:"Connect wallet"}).click();await pick(page);}
  await page.locator(".drops tbody tr").first().waitFor({timeout:60000});
}
let link="",plain="";
try{
  await step("A link shown again",async()=>{
    const asked:string[]=[];
    const {context,page}=await open(browser,{wallet:{key:sender,asked}});
    const sent=record(context);
    link=await fund(page,"3","Lunch is on me");
    check(asked.join()==="message,transaction","the first drop takes one signature and one payment: "+asked);
    check(await page.getByText("Anyone with this link or QR code can claim. You can get it again from your dashboard.").isVisible(),"the share page says the link can be shown again");
    await page.getByRole("button",{name:"Create another drop"}).click();
    await page.getByLabel("Amount per recipient").fill("2");
    await shoot(page,"02-planner-wallet-remembered");
    await page.getByRole("button",{name:/Fund/}).click();
    await page.getByText("Drop funded").waitFor({timeout:90000});
    check(asked.join()==="message,transaction,transaction","a second drop in the same visit only asks for the payment: "+asked);
    asked.length=0;
    await dashboard(page);
    await page.getByRole("row",{name:/3\.00 XLM/}).getByRole("button",{name:"Show link"}).click();
    const dialog=page.getByRole("dialog",{name:"Your private link"});
    await dialog.getByRole("button",{name:"Copy private link"}).click({timeout:30000});
    check(await copied(page)===link,"the dashboard makes exactly the same link, with its note");
    check(asked.join()==="message","showing it again takes one signature and no payment: "+asked);
    await redact(page,link);
    await shoot(page,"35-dashboard-link-again");
    const secret=link.split("#")[1].split(".")[0];
    check(!sent.some(r=>r.text.includes(secret)),"the key is not in any request");
    check(!await page.evaluate(s=>JSON.stringify({...localStorage,...sessionStorage}).includes(s),secret),"the key is not in browser storage");
  });
  await step("The same link from another computer",async()=>{
    const {page}=await open(browser,{wallet:{key:sender}});
    await dashboard(page,false);
    await page.getByRole("row",{name:/3\.00 XLM/}).getByRole("button",{name:"Show link"}).click();
    const dialog=page.getByRole("dialog",{name:"Your private link"});
    await dialog.getByText(/doesn’t have your note/).waitFor({timeout:30000});
    await dialog.getByRole("button",{name:"Copy private link"}).click();
    plain=await copied(page);
    check(plain===link.split(".Lunch")[0],"another browser makes the same link without the note, and says so");
  });
  await step("The same drop twice in one second",async()=>{
    const twin=Keypair.random();
    await server.requestAirdrop(twin.publicKey());
    const {context,page}=await open(browser,{wallet:{key:twin}});
    // The page's clock stands still, so both drops get the same expiry.
    await context.addInitScript(at=>{Date.now=()=>at;},Date.now());
    const first=await fund(page,"1.5");
    await page.getByRole("button",{name:"Create another drop"}).click();
    await page.getByLabel("Amount per recipient").fill("1.5");
    await page.getByRole("button",{name:/Fund/}).click();
    await page.getByText("Drop funded").waitFor({timeout:90000});
    const second=await linkOn(page),parts=[first,second].map(url=>url.match(/claim\/(\d+)#(S[A-Z2-7]{55})$/)!);
    const [a,b]=await Promise.all(parts.map(p=>read(vault,"get",u64(BigInt(p[1]))))) as {terms:{expires_ms:bigint;per_slot:bigint}}[];
    check(a.terms.expires_ms===b.terms.expires_ms&&a.terms.per_slot===b.terms.per_slot,"two drops have the same amount and expiry second");
    check(parts[0][1]!==parts[1][1]&&parts[0][2]!==parts[1][2],"their links have different keys");
    const opens=(id:string,key:string)=>simulate(vault,"claim",claimArgs(vault,BigInt(id),twin.publicKey(),Keypair.fromSecret(key))).then(()=>true,()=>false);
    check(await opens(parts[1][1],parts[1][2])&&!await opens(parts[1][1],parts[0][2])&&!await opens(parts[0][1],parts[1][2]),"the vault refuses each link's key for the other drop");
    await dashboard(page);
    const again:string[]=[];
    for(const n of [0,1]){
      await page.getByRole("button",{name:"Show link"}).nth(n).click();
      const dialog=page.getByRole("dialog",{name:"Your private link"});
      await dialog.getByRole("button",{name:"Copy private link"}).click({timeout:30000});
      again.push(await copied(page));
      await page.keyboard.press("Escape");
    }
    check(again.sort().join()===[first,second].sort().join(),"the dashboard makes both links again");
  });
  await step("Links from earlier versions",async()=>{
    const early=Keypair.random(),me=early.publicKey(),saved:string[]=[];
    await server.requestAirdrop(me);
    for(const version of [1,2]){
      const draft={occasion:0,asset:tokens.XLM,amount:BigInt(version)*10000000n,slots:1,expires:BigInt(Math.floor(Date.now()/1000)+86400)*1000n,note:""};
      const root=early.sign(hash(Buffer.from("Stellar Signed Message:\n"+linkMessage(base,vault,version))));
      const key=await linkKey(new Uint8Array(root),vault,me,draftTerms(draft),version),tx=await prepared(me,vault,"create",createArgs(me,draft,key));
      tx.sign(early);
      saved.push(base+"/claim/"+(await submit(tx)).value+"#"+key.secret());
    }
    const asked:string[]=[],{page}=await open(browser,{wallet:{key:early,asked}});
    await dashboard(page,false);
    for(const [i,amount] of [[1,"2.00"],[0,"1.00"]] as const){
      await page.getByRole("row",{name:new RegExp(amount.replace(".","\\.")+" XLM")}).getByRole("button",{name:"Show link"}).click();
      const dialog=page.getByRole("dialog",{name:"Your private link"});
      await dialog.getByRole("button",{name:"Copy private link"}).click({timeout:30000});
      check(await copied(page)===saved[i],"a version "+(i+1)+" link is made again");
      await page.keyboard.press("Escape");
    }
    check(asked.join()==="message,message","each earlier version takes one signature: "+asked);
    await page.goto(saved[0]);
    await page.getByRole("button",{name:/^Claim .*Passkey/}).waitFor({timeout:30000});
    check(true,"and an old link still opens");
  });
  await step("A passkey on a new device",async()=>{
    const first=await open(browser),device=await authenticator(first.context,first.page);
    await first.page.goto(plain);
    await first.page.getByRole("button",{name:/^Claim .*Passkey/}).click();
    await first.page.getByRole("heading",{name:"3.00 XLM claimed"}).waitFor({timeout:120000});
    check(true,"the remade link pays out");
    await first.page.goto(base+"/vault");
    const account=await first.page.locator("code[title^=C]").getAttribute("title",{timeout:60000});

    await first.page.getByLabel("Amount").fill("1");
    await first.page.getByRole("button",{name:/Re-Drop/}).click();
    await first.page.getByRole("button",{name:"Create link"}).click();
    await first.page.getByText("Drop funded").waitFor({timeout:90000});
    const again=await linkOn(first.page);
    check(await first.page.getByText("You can get it again from your dashboard.").last().isVisible(),"a passkey's own links can be shown again");
    await first.page.goto(base+"/dashboard",{waitUntil:"networkidle"});
    await first.page.getByRole("button",{name:/passkey/i}).click();
    await first.page.getByRole("button",{name:"Show link"}).click({timeout:60000});
    await first.page.getByRole("button",{name:"Copy private link"}).click({timeout:30000});
    check(await copied(first.page)===again,"the dashboard makes the passkey's link again");

    const second=await open(browser),phone=await authenticator(second.context,second.page),sent=record(second.context);
    const [credential]=await device.credentials();
    await phone.sync(credential);
    await second.page.goto(base+"/vault",{waitUntil:"networkidle"});
    await second.page.getByRole("button",{name:/Sign in/}).click();
    const found=second.page.locator("code[title^=C]");
    await found.waitFor({timeout:60000});
    check(await found.getAttribute("title")===account,"a new device opens the same account with the synced passkey");
    await second.page.getByText("2.00",{exact:true}).first().waitFor({timeout:30000});
    const hosts=[...new Set(sent.filter(r=>r.url.startsWith("http")).map(r=>new URL(r.url).host))];
    check(hosts.every(h=>h===new URL(base).host||h.endsWith(".stellar.org"))&&["challenge","account"].every(path=>sent.filter(r=>r.url===base+"/api/lookup/"+path).length===1),"the account came from Dropkey's own lookup, after one signed challenge: "+hosts);
    await second.page.getByLabel("Amount").fill("1");
    await second.page.getByRole("button",{name:/Re-Drop/}).click();
    await second.page.getByRole("button",{name:"Create link"}).click();
    await second.page.getByText("Drop funded").waitFor({timeout:90000});
    check(true,"the new device can spend from it");
    // Real password managers sync the PRF secret with the passkey. The virtual authenticator can't copy it,
    // so here the second device shows what a passkey without PRF gets.
    check(await second.page.getByText("Save it now: this wallet or passkey can’t make it again.").isVisible(),"a passkey without PRF is told to save the link");
  });
  await step("A passkey without an account",async()=>{
    const {context,page}=await open(browser),device=await authenticator(context,page);
    const {publicKey:_,privateKey}=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign"]) as CryptoKeyPair;
    await device.sync({credentialId:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64"),isResidentCredential:true,rpId:new URL(base).hostname,
      privateKey:Buffer.from(await crypto.subtle.exportKey("pkcs8",privateKey)).toString("base64"),userHandle:Buffer.from("someone").toString("base64"),signCount:0});
    await page.goto(base+"/vault",{waitUntil:"networkidle"});
    await page.getByRole("button",{name:/Sign in/}).click();
    await page.getByText("This passkey has no Dropkey account yet. Claim a drop to create one, or choose another passkey.").waitFor({timeout:30000});
    check(true,"an unknown passkey is explained");
    await shoot(page,"20-vault-error-unknown-passkey");
  });
  await step("Thirty different amounts",async()=>{
    const asked:string[]=[],people=Array.from({length:30},(_,i)=>Keypair.random().publicKey()+","+(1+i/100).toFixed(2));
    const {page}=await open(browser,{wallet:{key:sender,asked}});
    await page.goto(base,{waitUntil:"networkidle"});
    await page.getByRole("button",{name:"Payouts & Refunds"}).click();
    await page.getByLabel(/Recipients, one per line/).fill(people.join("\n"));
    await page.getByLabel("Asset").selectOption("XLM");
    await page.getByLabel("Reference ID").fill("INV-30");
    check(await page.getByText(/30 recipients .* 3 wallet approvals/).isVisible(),"the preview promises 3 approvals");
    await shoot(page,"06-payouts-preview-many");
    const before=await balance(vault);
    await page.getByRole("button",{name:"Fund 30 payments"}).click();
    await pick(page);
    await page.getByText("Payouts funded").waitFor({timeout:180000});
    check(asked.join()==="message,transaction,transaction","30 amounts took exactly those 3: "+asked);
    check(await balance(vault)-before===343500000n,"the vault escrowed exactly 34.35 XLM");
    const save=async(button:ReturnType<Page["getByRole"]>)=>{
      const [file]=await Promise.all([page.waitForEvent("download"),button.click()]);
      return readFileSync(await file.path(),"utf8").trim().split("\n").slice(1).sort();
    };
    const saved=await save(page.getByRole("button",{name:/Download/}));
    check(saved.length===30&&new Set(saved.map(r=>r.split(",")[3])).size===30,"30 links in 30 drops");
    asked.length=0;
    await dashboard(page);
    await page.getByRole("button",{name:"Show links"}).first().click();
    const dialog=page.getByRole("dialog",{name:"Payout links"});
    await dialog.getByRole("button",{name:/Download/}).waitFor({timeout:60000});
    check((await save(dialog.getByRole("button",{name:/Download/}))).join()===saved.join()&&asked.join()==="message","the dashboard makes all 30 links again with one signature");
    await shoot(page,"35-dashboard-payout-links");

    const other=await open(browser,{wallet:{key:sender}});
    await dashboard(other.page,false);
    await other.page.getByRole("button",{name:"Show links"}).first().click();
    const form=other.page.getByRole("dialog",{name:"Payout links"});
    await form.getByLabel(/Recipients/).fill(people.slice(1).join("\n"));
    await form.getByRole("button",{name:"Make the links"}).click();
    await form.getByText(/doesn’t match the payout/).waitFor({timeout:10000});
    check(true,"a list with someone missing is refused");
    await form.getByLabel(/Recipients/).fill(people.join("\n"));
    await shoot(other.page,"35-dashboard-payout-list");
    await form.getByRole("button",{name:"Make the links"}).click();
    await form.getByRole("button",{name:"Copy link"}).first().click({timeout:60000});
    const [to]=(await copied(other.page)).split("#")[1].split(".");
    check(saved.some(r=>r.startsWith(to)&&r.endsWith(".INV-30")),"another browser makes them from the pasted list");
    const row=saved.find(r=>r.startsWith(to))!.split(",")[4].replace(/\.INV-30$/,"");
    check(await copied(other.page)===row,"the pasted list gives the same link, without the reference");
  });
  await step("A wallet that cannot sign messages",async()=>{
    const asked:string[]=[];
    const {page}=await open(browser,{wallet:{key:mute,asked,mute:true}});
    const made=await fund(page,"1");
    check(/#S[A-Z2-7]{55}$/.test(made)&&asked.join()==="transaction","it still makes a working link");
    check(await page.getByText("Save it now: this wallet or passkey can’t make it again.").isVisible(),"and is told to save it");
    await dashboard(page);
    await page.getByRole("button",{name:"Show link"}).click();
    await page.getByText("This wallet can’t make links again. The links you saved still work.").waitFor({timeout:30000});
    check(true,"the dashboard explains why the link can't be shown");
  });
  await step("The wallet picker by keyboard",async()=>{
    const {page}=await open(browser,{wallet:{key:sender}});
    await page.goto(base+"/dashboard",{waitUntil:"networkidle"});
    await page.getByRole("button",{name:"Connect wallet"}).press("Enter");
    const row=page.getByRole("dialog",{name:"Choose a wallet"}).getByRole("button",{name:/Varial/});
    await row.waitFor({timeout:20000});
    check(await page.evaluate(()=>!!document.activeElement?.closest(".stellar-wallets-kit li")),"the first wallet has focus");
    await row.press("Enter");
    await page.locator(".drops tbody tr").first().waitFor({timeout:60000});
    check(true,"Enter chooses a wallet");
  });
}finally{await browser.close();}
writeFileSync(new URL("./recovery-result.json",import.meta.url),JSON.stringify({issues,shots},null,2));
console.log("issues",issues);
process.exitCode=issues.some(i=>i.startsWith("FAILED"))?1:0;
