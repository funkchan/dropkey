import {Buffer} from "buffer";
import type {DropState,Link} from "../apps/web/lib/api.ts";
import {Keypair,matches,signClaim,validClaim} from "./chain.ts";
import {notice} from "../apps/web/lib/failure.ts";

// Fragments never reach a server. They hold a private key, or an address with the one signature
// that lets that address claim. The note follows, because only its hash is on-chain.
const note=(text:string)=>text?"."+encodeURIComponent(text):"";
export const openFragment=(key:Keypair,text:string)=>key.secret()+note(text);
export const boundFragment=(vault:string,id:bigint,to:string,key:Keypair,text:string)=>
  to+"."+Buffer.from(signClaim(vault,id,to,key)).toString("base64").replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")+note(text);

const mismatch="This link does not match the drop. Ask the sender for the full link.";
export function openLink(vault:string,d:DropState,fragment:string):Link{
  if(d.terms.code_hash)throw notice("This drop needs a separate code, which this page does not support yet.");
  const [first,...rest]=fragment.split(".");
  const link:Link={note:""};
  if(d.terms.link_key){
    if(!first)throw notice("This link is incomplete. Open the full link from the sender, including everything after the #.");
    if(/^[GC][A-Z2-7]{55}$/.test(first)){
      const signature=Buffer.from((rest.shift()??"").replace(/-/g,"+").replace(/_/g,"/"),"base64");
      let valid=false;
      try{valid=signature.length===64&&validClaim(vault,d.id,first,d.terms.link_key,signature);}catch{/* reported below */}
      if(!valid)throw notice(mismatch);
      link.bound={to:first,signature};
    }else{
      let key:Keypair|undefined;
      try{key=Keypair.fromSecret(first);}catch{/* reported below */}
      if(!key?.rawPublicKey().every((b:number,i:number)=>b===d.terms.link_key?.[i]))throw notice(mismatch);
      link.seed=first;
    }
  }
  let text="";
  try{text=decodeURIComponent(rest.join("."));}catch{/* an altered note is not shown */}
  if(text&&matches(text,d.terms.metadata_hash))link.note=text;
  return link;
}
