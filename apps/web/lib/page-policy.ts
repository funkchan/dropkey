// Claim pages hold a private key in the URL fragment, so pages run no third-party scripts and
// talk only to Stellar, the two relays and the account lookup.
export function pageHeaders(nonce:string,origin:string):Record<string,string>{
  const policy={
    "default-src":"'none'",
    "script-src":"'self' 'nonce-"+nonce+"'",
    // The relays and the account lookup are named in full. 'self' would let an injected script report to /cdn-cgi/ on this domain.
    "connect-src":"https://soroban-testnet.stellar.org https://horizon-testnet.stellar.org "+origin+"/api/channels "+origin+"/api/claims "+origin+"/api/lookup/",
    // The nonce is for the wallet picker's rules. See layout.tsx.
    "style-src":"'self' 'nonce-"+nonce+"'",
    "font-src":"'self'",
    // QR codes are data URLs. Wallet icons are in public/wallets.
    "img-src":"'self' data:",
    "base-uri":"'none'",
    "form-action":"'none'",
    "frame-ancestors":"'none'"
  };
  return {
    "Content-Security-Policy":Object.entries(policy).map(([name,value])=>name+" "+value).join("; "),
    "Referrer-Policy":"no-referrer"
  };
}
