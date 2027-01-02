import type {Metadata} from "next";

// Link previews need full addresses, and the live site is the one worth sharing.
export const site="https://handavi.funkchan.net";
export const summary="Send XLM, USDC or EURC by link on Stellar Testnet. Recipients claim with a passkey: no wallet needed and no fee.";
const image={url:site+"/brand/handavi-social-1200x630.png",width:1200,height:630,type:"image/png",
  alt:"Handavi. Send XLM, USDC or EURC as a link. No wallet needed, no fee for you, claw back unclaimed drops, batch payouts."};

// Next replaces these groups as a whole on each page, so every page gets the full set from here.
export function preview(path:string,title:string,description=summary):Metadata{
  return {
    title:{absolute:title},description,
    openGraph:{type:"website",siteName:"Handavi",title,description,url:site+path,images:[image]},
    twitter:{card:"summary_large_image",title,description,images:[image]}
  };
}
