// Attacks the two routes that pay fees and the account lookup, over plain HTTP. Needs a Workers build.
import {Keypair,claimArgs,createArgs,prepared,server,submit} from "../integrations/chain.ts";
import {base,check,issues,vaultId} from "./harness.ts";

const {vault,tokens}=vaultId;
const sender=Keypair.random(),taker=Keypair.random(),link=Keypair.random(),me=taker.publicKey();
await Promise.all([sender,taker].map(k=>server.requestAirdrop(k.publicKey())));
const post=async(path:string,body:unknown,origin=base)=>{
  const reply=await fetch(base+path,{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)});
  return {status:reply.status,body:await reply.json().catch(()=>undefined) as {hash?:string;challenge?:string}|undefined};
};
const status=async(...args:Parameters<typeof post>)=>(await post(...args)).status;
const now=()=>Math.floor(Date.now()/1000);

console.log("Account lookup");
const junk={id:"A".repeat(43),rawId:"A".repeat(43),type:"public-key",clientExtensionResults:{},response:{clientDataJSON:"e30",authenticatorData:"AA",signature:"AA"}};
check((await fetch(base+"/api/lookup/"+"ab".repeat(32))).status===404,"a credential ID alone gets nothing");
check((await fetch(base+"/api/lookup/account")).status===405,"the lookup cannot be read with GET");
check(await status("/api/lookup/challenge",{},"https://example.com")===403&&await status("/api/lookup/account",{},"https://example.com")===403,"another site is refused");
const {challenge}=(await post("/api/lookup/challenge",{})).body!;
check(/^[\w-]{43}$/.test(challenge??""),"the server hands out a random challenge");
const answers=[await status("/api/lookup/account",{}),await status("/api/lookup/account",{challenge:"made-up",response:junk}),
  await status("/api/lookup/account",{challenge,response:junk}),await status("/api/lookup/account",{challenge,response:junk})];
check(answers.every(code=>code===403),"no challenge, a made-up one, a bad signature and a used one all get the same answer: "+answers);

console.log("Wallet claims");
// Requests from an earlier run still count for a minute.
await new Promise(resolve=>setTimeout(resolve,61000));
const create=await prepared(sender.publicKey(),vault,"create",createArgs(sender.publicKey(),{occasion:0,asset:tokens.XLM,amount:10000000n,slots:1,expires:BigInt(now()+86400)*1000n,note:""},link));
create.sign(sender);
const id=(await submit(create)).value as bigint;
const claim=async(ends:number)=>{const tx=await prepared(me,vault,"claim",claimArgs(vault,id,me,link),now()+ends);tx.sign(taker);return {xdr:tx.toXdr()};};
check(await status("/api/claims",{xdr:"AAAA"},"https://example.com")===403,"another site is refused");
check(await status("/api/claims",{xdr:"AAAA"})===400,"junk is refused");
check(await status("/api/claims",await claim(120))===400,"a claim that stays open too long is refused");
check(await status("/api/claims",await claim(-5))===410,"an expired claim is named as such");
const good=await claim(50);
const both=await Promise.all([post("/api/claims",good),post("/api/claims",good)]);
check(both.map(r=>r.status).sort().join()==="200,409","the same claim sent twice at once is paid for once: "+both.map(r=>r.status));
const hash=both.find(r=>r.status===200)?.body?.hash;
let paid:{fee_account?:string;successful?:boolean}={};
for(let n=0;n<20&&!paid.fee_account;n++){
  await new Promise(resolve=>setTimeout(resolve,2000));
  paid=await fetch("https://horizon-testnet.stellar.org/transactions/"+hash).then(r=>r.ok?r.json():{});
}
check(paid.successful&&paid.fee_account!==me,"the claim succeeded and someone else paid the fee");
check(await status("/api/claims",good)===400,"a claim that would fail is not sent");
const more=[await status("/api/claims",good),await status("/api/claims",good),await status("/api/claims",good)];
check(more.join()==="400,400,429","one account gets five tries a minute, failed ones included: "+more);
const last=[await status("/api/claims",{xdr:"AAAA"}),await status("/api/claims",{xdr:"AAAA"})];
check(last.join()==="400,429","one visitor gets ten: "+last);
console.log("issues",issues);
process.exitCode=issues.length?1:0;
