import type {Metadata} from "next";
import {headers} from "next/headers";
import "./style.css";

const description="Send XLM, USDC or EURC by link on Stellar Testnet. Recipients claim with a passkey: no wallet needed and no fee.";
const image={url:"/brand/dropkey-social-1280x640.png",width:1280,height:640,alt:"Dropkey. Send money by link. Claimed in one tap."};
export const metadata:Metadata={
  metadataBase:new URL("https://dropkey.funkchan.net"),
  title:{default:"Dropkey · Send money by link",template:"%s · Dropkey"},
  description,
  openGraph:{type:"website",siteName:"Dropkey",title:"Dropkey · Send money by link",description,images:[image]},
  twitter:{card:"summary_large_image",title:"Dropkey · Send money by link",description,images:[image]},
  icons:{
    icon:[{url:"/brand/favicon-32x32.png",sizes:"32x32",type:"image/png"},{url:"/brand/dropkey-favicon-32.svg",type:"image/svg+xml"}],
    apple:{url:"/brand/apple-touch-icon.png",sizes:"180x180"}
  }
};

// Each page view needs its own script nonce, so pages are rendered per request. See middleware.ts.
export default async function Layout({ children }: { children: React.ReactNode }) {
  const nonce=(await headers()).get("content-security-policy")?.match(/'nonce-([^']+)'/)?.[1];
  // The wallet picker writes its rules into this element. Without it, it would add one that has no nonce.
  return <html lang="en"><head><style data-library="" nonce={nonce} suppressHydrationWarning/></head><body>{children}</body></html>;
}
