import {hash} from "@stellar/stellar-sdk";
import {Buffer} from "buffer";
import {Keypair,keyMessage,type Terms} from "./chain.ts";

// A drop's key comes from one secret, which only the sender's wallet or passkey can produce, and the
// drop's own terms. Those are on-chain, so the sender can make the same link again at any time.
// The vault picks a drop's id after it receives the key, so the id cannot be part of this.

// Whoever holds this signature can claim the sender's open drops, so the text names the one site to sign it on.
export const linkMessage=(origin:string,vault:string)=>[
  "Dropkey claim links","",
  "Sign to create your claim links and to show them again later. This moves no money.","",
  "Only sign this on "+origin+". Anyone with this signature can open your drops.","",
  "Vault: "+vault,"Network: Stellar Testnet"].join("\n");

// Wallets return base64 or hex. A signature that is not a standard SEP-53 one might not come out the
// same next time, so it is not used.
export function messageSecret(address:string,message:string,signed:unknown):Uint8Array|undefined{
  if(typeof signed!=="string")return;
  const signature=Buffer.from(signed,/^[0-9a-f]{128}$/i.test(signed)?"hex":"base64");
  const digest=hash(Buffer.from("Stellar Signed Message:\n"+message,"utf8"));
  try{if(signature.length===64&&Keypair.fromPublicKey(address).verify(digest,signature))return new Uint8Array(signature);}
  catch{/* not usable */}
}

export async function linkKey(secret:Uint8Array,vault:string,creator:string,terms:Terms):Promise<Keypair>{
  const key=await crypto.subtle.importKey("raw",new Uint8Array(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const seed=await crypto.subtle.sign("HMAC",key,new Uint8Array(keyMessage(vault,creator,terms)));
  return Keypair.fromRawEd25519Seed(Buffer.from(seed));
}
