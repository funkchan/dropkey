import {test} from "node:test";
import assert from "node:assert/strict";
import {Buffer} from "node:buffer";
import {hkdfSync} from "node:crypto";
import {scValToNative,xdr} from "@stellar/stellar-sdk";
import type {Draft} from "../apps/web/lib/api.ts";
import {Keypair,batchArgs,createArgs,draftTerms,hash,keyMessage,linkVersion,network,type Terms} from "./chain.ts";
import {linkKey,linkMessage,messageSecret,passkeyInput} from "./keys.ts";
import {openFragment} from "./links.ts";

const vault="CB6PJ34IN72YDGLVFJQ2ZRUCYSDTJKNLC7B7ZAN54KUVYFMYPZGH2RIS";
const asset="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const sender=Keypair.random(),creator=sender.publicKey();
const message=linkMessage("https://dropkey.test",vault);
const sign=(key=sender,text=message)=>Buffer.from(key.sign(hash(Buffer.from("Stellar Signed Message:\n"+text))));
const draft:Draft={occasion:0,asset,amount:25000000n,slots:1,expires:1800000000000n,note:"Lunch"};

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
test("the message names the site and says it moves no money",()=>{
  assert.match(message,/Only sign this on https:\/\/dropkey\.test\./);
  assert.match(message,/moves no money/);
  for(const line of ["Purpose: claim links","Version: 2","Vault: "+vault,"Network: "+network])assert(message.split("\n").includes(line),line);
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
});
test("every term, the sender, the vault and the secret change the key",async()=>{
  const secret=new Uint8Array(sign()),keys=new Set<string>();
  const add=async(d=draft,by=creator,at=vault,from=secret)=>keys.add((await linkKey(from,at,by,draftTerms(d))).secret());
  await add();
  for(const change of [{occasion:1},{asset:vault},{amount:1n},{slots:2},{expires:1800000001000n},{note:"Dinner"}])await add({...draft,...change});
  await add(draft,Keypair.random().publicKey());
  await add(draft,creator,asset);
  await add(draft,creator,vault,new Uint8Array(64));
  assert.equal(keys.size,10);
});
test("a batch carries the same terms as separate drops",()=>{
  const key=Keypair.random(),other={...draft,amount:7n};
  const [by,at,list]=batchArgs(creator,vault,[[draft,key],[other,key]]);
  assert.equal(scValToNative(by),creator);
  assert.equal(scValToNative(at),vault);
  assert.deepEqual(scValToNative(list),[draft,other].map(d=>scValToNative(createArgs(creator,d,key)[1])));
});
