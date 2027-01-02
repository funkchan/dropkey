import {hash} from "@stellar/stellar-sdk";
import {Buffer} from "buffer";
import type {Draft} from "../apps/web/lib/api.ts";
import {salted} from "../apps/web/lib/drops.ts";
import {notice} from "../apps/web/lib/failure.ts";
import {Keypair,keyMessage,linkVersion,network,newNonce,type Terms} from "./chain.ts";

// A drop's key comes from one secret, which only the sender's wallet or passkey can produce, and what the
// vault stores about the drop. The sender can read that back, so the same link can be made again at any time.
// It includes a random nonce, so two drops never share a key, even with the same terms in the same second.
// The vault picks a drop's id after it receives the key, so the id cannot be part of this. Each recipient's
// claim signature does cover the drop's id and the recipient. See `signClaim`.

// Versions 1 and 2 had no nonce. They only show older links again and can go once those drops have expired.
export const versionsOf=(t:Terms)=>salted(t.metadata_hash)?[linkVersion]:[2,1];

// Wallet signatures keep naming the original site so links funded there can still be made again.
export const signedSite="https://dropkey.funkchan.net";
export const liveSite="https://handavi.funkchan.net";
export const messageOrigin=(origin:string)=>origin===liveSite?signedSite:origin;

// Whoever holds this signature can claim the sender's open drops, so the text names the one site to sign it on.
export const linkMessage=(origin:string,vault:string,version=linkVersion)=>(version>2?[
  "Dropkey claim links","",
  "This signature can rebuild all your Dropkey links — only sign on "+new URL(origin).host,"",
  "It moves no money.","",
  "Purpose: rebuild claim links","Version: "+version,"Site: "+origin,"Vault: "+vault,"Network: Stellar Testnet ("+network+")"]:[
  "Dropkey claim links","",
  "Sign to create your claim links and to show them again later. This moves no money.","",
  "Only sign this on "+origin+". Anyone with this signature can open your drops.","",
  ...(version===2?["Purpose: claim links","Version: 2"]:[]),"Vault: "+vault,"Network: "+(version===2?network:"Stellar Testnet")]).join("\n");
// What a passkey is asked for instead. It returns the same secret each time for the same input.
export const passkeyInput=(vault:string,version=linkVersion)=>
  hash(Buffer.from(version===1?"dropkey-links-v1:"+vault:["dropkey-links",version,network,vault].join("|")));

// Wallets return base64 or hex. A signature that is not a standard SEP-53 one might not come out the
// same next time, so it is not used.
export function messageSecret(address:string,message:string,signed:unknown):Uint8Array|undefined{
  if(typeof signed!=="string")return;
  const signature=Buffer.from(signed,/^[0-9a-f]{128}$/i.test(signed)?"hex":"base64");
  const digest=hash(Buffer.from("Stellar Signed Message:\n"+message,"utf8"));
  try{if(signature.length===64&&Keypair.fromPublicKey(address).verify(digest,signature))return new Uint8Array(signature);}
  catch{/* not usable */}
}

// HKDF, so neither the signature nor anything that reveals it is ever in a link.
export async function linkKey(secret:Uint8Array,vault:string,creator:string,terms:Terms,version=linkVersion):Promise<Keypair>{
  if(version>2&&!salted(terms.metadata_hash))throw Error("A link key needs a nonce");
  const root=new Uint8Array(secret),info=new Uint8Array(keyMessage(vault,creator,terms,version));
  if(version===1){
    const key=await crypto.subtle.importKey("raw",root,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
    return Keypair.fromRawEd25519Seed(Buffer.from(await crypto.subtle.sign("HMAC",key,info)));
  }
  const key=await crypto.subtle.importKey("raw",root,"HKDF",false,["deriveBits"]);
  const seed=await crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt:new Uint8Array(hash(Buffer.from("dropkey-link-key"))),info},key,256);
  return Keypair.fromRawEd25519Seed(Buffer.from(seed));
}

// Gives drops that are funded together one new nonce and makes their keys. None may be in use already. The
// nonce rules that out unless the browser's random numbers are broken, and then nothing is funded.
export async function distinctKeys<T extends Draft>(drafts:T[],derive:(draft:T)=>Promise<Keypair>,used:ReadonlySet<string>,nonce=newNonce){
  for(let tries=0;tries<3;tries++){
    const salt=nonce();
    const made=await Promise.all(drafts.map(async plain=>{const draft={...plain,nonce:salt};return {draft,key:await derive(draft)};}));
    const keys=new Set(made.map(({key})=>Buffer.from(key.rawPublicKey()).toString("hex")));
    if(keys.size===made.length&&![...keys].some(key=>used.has(key)))return made;
  }
  throw notice("Handavi couldn’t make a link that differs from every other drop’s, so nothing was sent. Reload the page and try again.");
}
