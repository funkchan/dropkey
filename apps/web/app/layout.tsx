import type {Metadata} from "next";
import {headers} from "next/headers";
import {preview,site} from "../lib/metadata";
import "./style.css";

export const metadata:Metadata={
  ...preview("/","Handavi · Send money by link"),
  metadataBase:new URL(site),
  applicationName:"Handavi",
  manifest:"/manifest.webmanifest",
  icons:{
    icon:[{url:"/favicon.ico",sizes:"any"},{url:"/brand/favicon-32x32.png",sizes:"32x32",type:"image/png"}],
    apple:{url:"/brand/apple-touch-icon.png",sizes:"180x180"}
  }
};

// Each page view needs its own script nonce, so pages are rendered per request. See middleware.ts.
export default async function Layout({ children }: { children: React.ReactNode }) {
  const nonce=(await headers()).get("content-security-policy")?.match(/'nonce-([^']+)'/)?.[1];
  // The wallet picker writes its rules into this element. Without it, it would add one that has no nonce.
  return <html lang="en"><head><style data-library="" nonce={nonce} suppressHydrationWarning/></head><body>{children}</body></html>;
}
