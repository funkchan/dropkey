import {hash} from "@stellar/stellar-sdk";
import {Buffer} from "buffer";
import {Keypair,keyMessage,linkVersion,network,type Terms} from "./chain.ts";

// A drop's key comes from one secret, which only the sender's wallet or passkey can produce, and the
// drop's own terms. Those are on-chain, so the sender can make the same link again at any time.
// The vault picks a drop's id after it receives the key, so the id cannot be part of this. Each recipient's
// claim signature does cover the drop's id and the recipient. See `signClaim`.

// Whoever holds this signature can claim the sender's open drops, so the text names the one site to sign it on.
export const linkMessage=(origin:string,vault:string)=>[
  "Dropkey claim links","",
  "Sign to create your claim links and to show them again later. This moves no money.","",
  "Only sign this on "+origin+". Anyone with this signature can open your drops.","",
  "Purpose: claim links","Version: "+linkVersion,"Vault: "+vault,"Network: "+network].join("\n");
// What a passkey is asked for instead. It returns the same secret each time for the same input.
export const passkeyInput=(vault:string)=>hash(Buffer.from(["dropkey-links",linkVersion,network,vault].join("|")));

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
export async function linkKey(secret:Uint8Array,vault:string,creator:string,terms:Terms):Promise<Keypair>{
  const root=await crypto.subtle.importKey("raw",new Uint8Array(secret),"HKDF",false,["deriveBits"]);
  const seed=await crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt:new Uint8Array(hash(Buffer.from("dropkey-link-key"))),
    info:new Uint8Array(keyMessage(vault,creator,terms))},root,256);
  return Keypair.fromRawEd25519Seed(Buffer.from(seed));
}
