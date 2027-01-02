import {test} from "node:test";
import assert from "node:assert/strict";
import {Buffer} from "node:buffer";
import {hkdfSync} from "node:crypto";
import {scValToNative,xdr} from "@stellar/stellar-sdk";
import type {Draft} from "../apps/web/lib/api.ts";
import {hasNote,together} from "../apps/web/lib/drops.ts";
import {Keypair,batchArgs,createArgs,draftTerms,hash,keyMessage,linkVersion,matches,network,newNonce,server,signClaim,usedKeys,validClaim,type Terms} from "./chain.ts";
import {distinctKeys,linkKey,linkMessage,messageOrigin,messageSecret,passkeyInput,versionsOf} from "./keys.ts";
import {openFragment} from "./links.ts";

const vault="CB6PJ34IN72YDGLVFJQ2ZRUCYSDTJKNLC7B7ZAN54KUVYFMYPZGH2RIS";
const asset="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const sender=Keypair.random(),creator=sender.publicKey();
const message=linkMessage("https://dropkey.test",vault);
const sign=(key=sender,text=message)=>Buffer.from(key.sign(hash(Buffer.from("Stellar Signed Message:\n"+text))));
const draft:Draft={occasion:0,asset,amount:25000000n,slots:1,expires:1800000000000n,note:"Lunch",nonce:new Uint8Array(12).fill(1)};

test("the same signature gives the same secret in base64 and hex",()=>{
  const signature=sign();
  for(const text of [signature.toString("base64"),signature.toString("hex")])
    assert.deepEqual(messageSecret(creator,message,text),new Uint8Array(signature));
});
test("a signature by someone else, over other text or in another format is not used",()=>{
  for(const signed of [sign(Keypair.random()).toString("base64"),sign(sender,message+" ").toString("base64"),
    Buffer.from(sender.sign(Buffer.from(message))).toString("base64"),"",undefined,"not a signature"])
    assert.equal(messageSecret(creator,message,signed),undefined);
});
test("the message names the site, the network and what the signature can do",()=>{
  const lines=linkMessage("https://dropkey.funkchan.net",vault).split("\n");
  for(const line of ["This signature can rebuild all your Dropkey links — only sign on dropkey.funkchan.net","It moves no money.","Purpose: rebuild claim links",
    "Version: 3","Site: https://dropkey.funkchan.net","Vault: "+vault,"Network: Stellar Testnet ("+network+")"])assert(lines.includes(line),line);
  assert.equal(new Set([1,2,3].map(v=>linkMessage("https://dropkey.test",vault,v))).size,3);
  assert.equal(messageOrigin("https://handavi.funkchan.net"),"https://dropkey.funkchan.net");
  assert.equal(linkMessage(messageOrigin("https://handavi.funkchan.net"),vault),linkMessage("https://dropkey.funkchan.net",vault));
});
test("a key can be made again from what the vault stores, without the note",async()=>{
  const secret=new Uint8Array(sign());
  const key=await linkKey(secret,vault,creator,draftTerms(draft));
  // What `get` returns after `create`.
  const stored=scValToNative(createArgs(creator,draft,key)[1]) as Terms&{link_key:Uint8Array};
  const again=await linkKey(secret,vault,creator,stored);
  assert.equal(again.secret(),key.secret());
  assert.deepEqual(new Uint8Array(stored.link_key),new Uint8Array(key.rawPublicKey()));
});
test("the key is HKDF-SHA256 of the signature, and the link never holds the signature",async()=>{
  const signature=sign(),key=await linkKey(new Uint8Array(signature),vault,creator,draftTerms(draft));
  const info=keyMessage(vault,creator,draftTerms(draft));
  assert.equal(key.secret(),Keypair.fromRawEd25519Seed(Buffer.from(hkdfSync("sha256",signature,hash(Buffer.from("dropkey-link-key")),info,32))).secret());
  const [tag,version]=scValToNative(xdr.ScVal.fromXdr(info)) as [string,number];
  assert.deepEqual([tag,version],["dropkey_key",linkVersion]);
  const fragment=openFragment(key,"Lunch");
  for(const text of [signature.toString("base64"),signature.toString("base64url"),signature.toString("hex")])assert(!fragment.includes(text));
});
test("a passkey's input depends on the vault",()=>{
  assert.equal(passkeyInput(vault).length,32);
  assert.notDeepEqual(passkeyInput(vault),passkeyInput(asset));
  assert.notDeepEqual(passkeyInput(vault),passkeyInput(vault,2));
});
test("every term, the sender, the vault and the secret change the key",async()=>{
  const secret=new Uint8Array(sign()),keys=new Set<string>();
  const add=async(d=draft,by=creator,at=vault,from=secret)=>keys.add((await linkKey(from,at,by,draftTerms(d))).secret());
  await add();
  for(const change of [{occasion:1},{asset:vault},{amount:1n},{slots:2},{expires:1800000001000n},{note:"Dinner"},{nonce:new Uint8Array(12)}])await add({...draft,...change});
  await add(draft,Keypair.random().publicKey());
  await add(draft,creator,asset);
  await add(draft,creator,vault,new Uint8Array(64));
  assert.equal(keys.size,11);
});
test("a batch carries the same terms as separate drops",()=>{
  const key=Keypair.random(),other={...draft,amount:7n};
  const [by,at,list]=batchArgs(creator,vault,[[draft,key],[other,key]]);
  assert.equal(scValToNative(by),creator);
  assert.equal(scValToNative(at),vault);
  assert.deepEqual(scValToNative(list),[draft,other].map(d=>scValToNative(createArgs(creator,d,key)[1])));
});

const hex=(key:{rawPublicKey():Uint8Array})=>Buffer.from(key.rawPublicKey()).toString("hex");
const root=new Uint8Array(sign()),derive=(d:Draft)=>linkKey(root,vault,creator,draftTerms(d));
const {nonce:_,...plain}=draft;
test("the same drop twice in the same second gets two keys, and neither link opens the other",async()=>{
  // Nothing is known about the first drop when the second is made, as on two devices at once.
  const [[a],[b]]=await Promise.all([distinctKeys([plain],derive,new Set()),distinctKeys([plain],derive,new Set())]);
  assert.equal(draftTerms(a.draft).expires_ms,draftTerms(b.draft).expires_ms);
  assert.notEqual(hex(a.key),hex(b.key));
  const taker=Keypair.random().publicKey(),opens=(key:Keypair,drop:Keypair)=>validClaim(vault,2n,taker,drop.rawPublicKey(),signClaim(vault,2n,taker,key));
  assert(opens(b.key,b.key));
  assert(!opens(a.key,b.key));
  // Both are made again from what the vault stores.
  for(const {draft:d,key} of [a,b]){
    const stored=scValToNative(createArgs(creator,d,key)[1]) as Terms;
    assert.deepEqual(versionsOf(stored),[linkVersion]);
    assert.equal((await linkKey(root,vault,creator,stored)).secret(),key.secret());
  }
});
test("a key without a nonce is never made",async()=>{
  await assert.rejects(linkKey(root,vault,creator,draftTerms(plain)),/nonce/);
});
test("a key that is in use gets a new nonce, and nothing is funded if that does not help",async()=>{
  const first=new Uint8Array(12).fill(1),second=new Uint8Array(12).fill(2),taken=new Set([hex(await derive({...plain,nonce:first}))]);
  const nonces=[first,second];
  const [{draft:d}]=await distinctKeys([plain],derive,taken,()=>nonces.shift()!);
  assert.deepEqual(d.nonce,second);
  let tries=0;
  await assert.rejects(distinctKeys([plain],derive,taken,()=>{tries++;return first;}),{message:/nothing was sent/});
  assert.equal(tries,3);
  await assert.rejects(distinctKeys([plain,plain],derive,new Set()),{message:/nothing was sent/},"two equal drops in one payout");
});
test("the keys of every drop in the vault are read, page by page",async t=>{
  const map=(name:string,val:xdr.ScVal)=>xdr.ScVal.scvMap([new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(name),val})]);
  const asked:number[]=[];
  let n=0,count=true;
  t.mock.method(server,"getLedgerEntries",async(...keys:unknown[])=>{
    asked.push(keys.length);
    const values=asked.length===1?[{type:"scvContractInstance",value:{storage:count?[{key:xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("NextId")]),val:xdr.ScVal.scvU64(404n)}]:[]}}]:
      // The first 200 drops are archived, so Stellar returns none of them.
      asked.length===2?[]:keys.map(()=>{
        const link_key=Buffer.alloc(32);link_key.writeUInt32BE(++n);
        return map("terms",map("link_key",n===5?xdr.ScVal.scvVoid():xdr.ScVal.scvBytes(link_key)));
      });
    return {entries:values.map(val=>({val:{type:"contractData",value:{val}}}))};
  });
  const used=await usedKeys(vault);
  assert.equal(used.size,202);
  assert(used.has("000000cb"+"0".repeat(56)));
  assert.deepEqual(asked,[1,200,200,3]);
  asked.length=0;count=false;
  assert.equal((await usedKeys(vault)).size,0,"a new vault");
});
test("nothing is assumed about the vault if it cannot be read",async t=>{
  t.mock.method(server,"getLedgerEntries",async()=>({entries:[]}));
  await assert.rejects(usedKeys(vault),{message:/nothing was sent/});
});
test("links from both earlier versions can still be made again",async()=>{
  // Recorded with the code of those versions.
  const old=Keypair.fromRawEd25519Seed(Buffer.alloc(32,7)),terms=draftTerms(plain);
  const known:Record<number,[message:string,passkey:string,key:string]>={
    1:["d6f66a11bf19d288640f8e912f0889511fc878a13902f52e658f8a223f8979ab","a7051c18528e1623f496e6e56804a807be3700065fb7a9c3ef48060469893c54","d1db69ee26795b5cccaf81ef58e162f105c7f4cac9aa40ca0881ce4e4aeffd4c"],
    2:["a7766efa8340b0da2d297a090a0ffea824a2c43107f5547033ba4ca4753c71af","2af382e5188be8e948d0301a5ed55ae9cb06cc6ce9b120865ab5810f0c46f10e","c099d45c367c606bb748006e1e94972103b03d3ee9b2405f1bec0c29338f1fd4"]};
  assert.deepEqual(versionsOf(terms),[2,1]);
  for(const version of versionsOf(terms)){
    const text=linkMessage("https://dropkey.funkchan.net",vault,version),[message,passkey,key]=known[version];
    assert.equal(Buffer.from(hash(Buffer.from(text))).toString("hex"),message);
    assert.equal(Buffer.from(passkeyInput(vault,version)).toString("hex"),passkey);
    assert.equal(hex(await linkKey(new Uint8Array(sign(old,text)),vault,old.publicKey(),terms,version)),key);
  }
});
test("notes are checked in old and new drops, and payouts stay together",async()=>{
  for(const nonce of [undefined,newNonce()])for(const note of ["","Lunch","Zażółć"]){
    const stored=draftTerms({...plain,note,nonce}).metadata_hash;
    assert.equal(stored.length,32);
    assert(matches(note,stored));
    assert(!matches(note+"!",stored));
    assert.equal(hasNote({terms:{metadata_hash:stored}} as Parameters<typeof hasNote>[0]),!!note);
  }
  const payout=async()=>(await distinctKeys([1n,2n].map(amount=>({...plain,occasion:1,amount})),derive,new Set())).map(({draft:d},i)=>
    ({id:BigInt(i),status:["Open"],terms:draftTerms(d)})) as unknown as Parameters<typeof together>[0];
  const [one,two]=[await payout(),await payout()];
  assert.deepEqual(together([...one,...two],one[0],0),one,"two equal payouts in one second are told apart");
});
