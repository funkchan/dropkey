// The wallet picker's look. Its icons are served from public/wallets, so opening it contacts no third party.
const hosted=new Set(["albedo","bitget","cactuslink","fordefi","hana","klever","lobstr","onekey","rabet","varial","xbull"]);

export function walletIcon(wallet:{productId:string;productName:string;productIcon:string}){
  const file=wallet.productId.toLowerCase().replace(/wallet$/,"");
  if(hosted.has(file))return "/wallets/"+file+".png";
  if(wallet.productIcon.startsWith("data:image/"))return wallet.productIcon;
  const letter=wallet.productName.match(/[a-z0-9]/i)?.[0].toUpperCase()??"?";
  return "data:image/svg+xml,"+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#e4e2db"/><text x="16" y="22" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="17" fill="#0f172a">${letter}</text></svg>`);
}

export const theme={
  "background":"#faf9f6","background-secondary":"#f3f2ee","foreground-strong":"#0f172a","foreground":"#0f172a",
  "foreground-secondary":"#54534e","primary":"#1d4ed8","primary-foreground":"#faf9f6","transparent":"rgba(0,0,0,0)",
  "lighter":"#faf9f6","light":"#f3f2ee","light-gray":"#cccac3","gray":"#6b6a64","danger":"#b91c1c","border":"#cccac3",
  "shadow":"0 1px 2px rgba(15,23,42,.08),0 24px 48px -16px rgba(15,23,42,.3)","border-radius":"12px",
  "font-family":"\"Plus Jakarta Sans\",system-ui,sans-serif"
};
