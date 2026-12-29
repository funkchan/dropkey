// Funds a recipient list, then checks that each link pays its own address and nobody else's.
import {writeFileSync,mkdtempSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import type {Page} from "playwright";
import {Buffer} from "node:buffer";
import {Keypair,addr,claimArgs,createArgs,prepared,read,server,simulate,submit} from "../integrations/chain.ts";
import {authenticator,base,check,clean,issues,launch,open,shoot,shots,vaultId} from "./harness.ts";

const {vault,tokens}=vaultId;
const sender=Keypair.random(),alice=Keypair.random(),bob=Keypair.random();
await Promise.all([sender,alice,bob].map(k=>server.requestAirdrop(k.publicKey())));
const balance=(who:string)=>read(tokens.XLM,"balance",addr(who)) as Promise<bigint>;
const pickWallet=async(page:Page)=>page.getByText("Varial",{exact:true}).first().click();
const browser=await launch();
const results:Record<string,unknown>={vault,sender:sender.publicKey()};
try{
  console.log("Passkey recipient");
  const holder=await open(browser);
  const device=await authenticator(holder.context,holder.page);
  const key=Keypair.random();
  const tx=await prepared(sender.publicKey(),vault,"create",createArgs(sender.publicKey(),{occasion:0,asset:tokens.XLM,amount:10000000n,slots:1,
    expires:BigInt(Math.floor(Date.now()/1000)+86400)*1000n,note:""},key));
  tx.sign(sender);
  const {value:first}=await submit(tx);
  await holder.page.goto(base+"/claim/"+first+"#"+key.secret());
  await holder.page.getByRole("button",{name:/^Claim .*Passkey/}).click();
  await holder.page.getByRole("heading",{name:/claimed/}).waitFor({timeout:120000});
  await holder.page.goto(base+"/vault");
  const account=holder.page.locator("code[title^=C]");
  await account.waitFor({timeout:60000});
  const passkey=(await account.getAttribute("title"))!;

  console.log("Fund the list");
  const {page}=await open(browser,{wallet:{key:sender}});
  await page.goto(base,{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"Payouts & Refunds"}).click();
  const file=join(mkdtempSync(join(tmpdir(),"dropkey-")),"payouts.csv");
  writeFileSync(file,"address,amount\n"+alice.publicKey()+",3\n"+bob.publicKey()+",4.5\n"+passkey+",3\n");
  await page.getByLabel(/upload a CSV/).setInputFiles(file);
  await page.getByLabel("Asset").selectOption("XLM");
  await page.getByLabel("Reference ID").fill("INV-2026-0412");
  await page.getByText("Total · 10.50 XLM").waitFor();
  check(await page.getByText(/3 recipients .* 2 wallet approvals/).isVisible(),"preview shows recipients, total and approvals before funding");
  await shoot(page,"06-payouts-preview");
  const before=await balance(vault);
  await page.getByRole("button",{name:"Fund 3 payments"}).click();
  await pickWallet(page);
  await page.getByText("Payouts funded").waitFor({timeout:120000});
  await shoot(page,"07-payouts-funded");
  check(await balance(vault)-before===105000000n,"the vault escrowed exactly 10.5 XLM");
  const [saved]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:/Download/}).click()]);
  const rows=readFileSync(await saved.path(),"utf8").trim().split("\n").slice(1).map(line=>line.split(","));
  const links=Object.fromEntries(rows.map(r=>[r[0],r[4]]));
  check(rows.length===3&&rows.every(r=>r[4].startsWith(base+"/claim/")&&r[4].includes("#"+r[0]+".")),"the CSV has one link per recipient on the public URL");
  check(!/#S[A-Z2-7]{55}/.test(rows.join()),"no payout link contains a private key");

  console.log("Wrong recipient");
  const thief=await open(browser,{wallet:{key:bob}});
  await thief.page.goto(links[alice.publicKey()]);
  await thief.page.getByRole("button",{name:/with your wallet/}).click();
  await pickWallet(thief.page);
  const short=(k:string)=>k.slice(0,4)+"…"+k.slice(-4);
  await thief.page.getByText("This drop is for "+short(alice.publicKey())+". You’re using "+short(bob.publicKey())+".").waitFor({timeout:30000});
  check(await thief.page.getByRole("button",{name:"Switch wallet"}).isVisible(),"a wrong recipient sees both addresses and can switch wallet");
  await shoot(thief.page,"14-claim-error-wrong-recipient");
  const [,id,signature]=links[alice.publicKey()].match(/claim\/(\d+)#[GC][A-Z2-7]{55}\.([\w-]+)/)!;
  const refused=await simulate(vault,"claim",claimArgs(vault,BigInt(id),bob.publicKey(),new Uint8Array(Buffer.from(signature,"base64url")))).then(()=>false,()=>true);
  check(refused,"the vault itself rejects the link's signature for another address");

  console.log("Wallet recipient");
  const receiver=await open(browser,{wallet:{key:alice}});
  await receiver.page.goto(links[alice.publicKey()]);
  await receiver.page.getByRole("button",{name:/with your wallet/}).waitFor({timeout:30000});
  check(await receiver.page.getByText("Only this account can claim it.").isVisible(),"a reserved link says who it is for");
  await shoot(receiver.page,"10-claim-ready-reserved-wallet");
  const had=await balance(alice.publicKey());
  await receiver.page.getByRole("button",{name:/with your wallet/}).click();
  await pickWallet(receiver.page);
  await receiver.page.getByRole("heading",{name:"3.00 XLM claimed"}).waitFor({timeout:120000});
  await shoot(receiver.page,"12-claim-receipt-wallet");
  const gained=await balance(alice.publicKey())-had;
  check(gained>29000000n&&gained<30000000n,"the wallet recipient received 3 XLM less its network fee");
  results.walletClaim=(await receiver.page.locator('a[href*="stellar.expert"]').first().getAttribute("href"))?.split("/").pop();

  console.log("Passkey recipient");
  await holder.page.goto(links[passkey]);
  await holder.page.getByRole("button",{name:/^Claim .*Passkey/}).waitFor({timeout:30000});
  await shoot(holder.page,"10-claim-ready-reserved-passkey");
  const held=await balance(passkey);
  await holder.page.getByRole("button",{name:/^Claim .*Passkey/}).click();
  await holder.page.getByRole("heading",{name:"3.00 XLM claimed"}).waitFor({timeout:120000});
  check(await balance(passkey)-held===30000000n,"the passkey recipient received exactly 3 XLM with no fee");
  check((await device.credentials()).length===1,"the passkey recipient still has one passkey");
  results.passkeyClaim=(await holder.page.locator('a[href*="stellar.expert"]').first().getAttribute("href"))?.split("/").pop();
  console.log(results);
}catch(e){
  check(false,"payouts completed: "+(e as Error).message.split("\n")[0]);
  for(const page of browser.contexts().flatMap(c=>c.pages()))console.log(await page.locator("body").innerText().then(t=>clean(t).slice(0,600)).catch(()=>""));
}finally{await browser.close();}
writeFileSync(new URL("./payouts-result.json",import.meta.url),JSON.stringify({results,issues,shots},null,2));
console.log("issues",issues);
process.exitCode=issues.some(i=>i.startsWith("FAILED"))?1:0;
