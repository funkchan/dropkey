import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import type {DropState} from "../apps/web/lib/api.ts";
import {Keypair,newNonce,noteData} from "./chain.ts";
import {boundFragment,openFragment,openLink} from "./links.ts";

const vault="CB6PJ34IN72YDGLVFJQ2ZRUCYSDTJKNLC7B7ZAN54KUVYFMYPZGH2RIS";
const key=Keypair.random(),alice=Keypair.random().publicKey(),bob=Keypair.random().publicKey();
const note="INV-7 · 50% done.";
const drop=(id=5n)=>({id,terms:{link_key:key.rawPublicKey(),metadata_hash:createHash("sha256").update(note).digest()}}) as unknown as DropState;

test("a bound link opens for its recipient and carries no key",()=>{
  const fragment=boundFragment(vault,5n,alice,key,note);
  assert(!fragment.includes(key.secret()));
  const link=openLink(vault,drop(),fragment);
  assert.equal(link.bound?.to,alice);
  assert.equal(link.seed,undefined);
  assert.equal(link.note,note);
});
test("a bound link cannot be moved to another address or drop",()=>{
  const fragment=boundFragment(vault,5n,alice,key,note);
  assert.throws(()=>openLink(vault,drop(),fragment.replace(alice,bob)),/does not match/);
  assert.throws(()=>openLink(vault,drop(6n),fragment),/does not match/);
  assert.throws(()=>openLink(vault,drop(),alice),/does not match/);
});
test("an open link carries the key and hides an altered note",()=>{
  assert.deepEqual(openLink(vault,drop(),openFragment(key,note)),{seed:key.secret(),note});
  assert.equal(openLink(vault,drop(),openFragment(key,"Altered")).note,"");
  assert.throws(()=>openLink(vault,drop(),""),/incomplete/);
  assert.throws(()=>openLink(vault,drop(),Keypair.random().secret()),/does not match/);
});
test("a note in a drop with a nonce is checked too",()=>{
  const d={...drop(),terms:{...drop().terms,metadata_hash:noteData(note,newNonce())}};
  assert.equal(openLink(vault,d,openFragment(key,note)).note,note);
  assert.equal(openLink(vault,d,openFragment(key,"Altered")).note,"");
});
