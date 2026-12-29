// The wallet picker's look. Its icons are served from public/wallets, so opening it contacts no third party.
const hosted=new Set(["albedo","bitget","cactuslink","fordefi","hana","klever","lobstr","onekey","rabet","varial","xbull"]);

export function walletIcon(wallet:{productId:string;productName:string;productIcon:string}){
  const file=wallet.productId.toLowerCase().replace(/wallet$/,"");
  if(hosted.has(file))return "/wallets/"+file+".png";
  // Inline pictures only. SVG is left out because it is a document, not just a picture.
  if(/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(wallet.productIcon))return wallet.productIcon;
  return "/wallets/other.png";
}

export const theme={
  "background":"#faf9f6","background-secondary":"#f3f2ee","foreground-strong":"#0f172a","foreground":"#0f172a",
  "foreground-secondary":"#54534e","primary":"#1d4ed8","primary-foreground":"#faf9f6","transparent":"rgba(0,0,0,0)",
  "lighter":"#faf9f6","light":"#f3f2ee","light-gray":"#cccac3","gray":"#6b6a64","danger":"#b91c1c","border":"#cccac3",
  "shadow":"0 1px 2px rgba(15,23,42,.08),0 24px 48px -16px rgba(15,23,42,.3)","border-radius":"12px",
  "font-family":"\"Plus Jakarta Sans Variable\",system-ui,sans-serif"
};

// The picker's rows and close button only react to a mouse. This lets a keyboard and screen reader use
// them, and keeps the page behind the picker out of reach while it is open.
export async function operable<T>(open:()=>Promise<T>):Promise<T>{
  const before=document.activeElement as HTMLElement|null,page=document.querySelector("main");
  const find=(selector:string)=>document.querySelector<HTMLElement>(".stellar-wallets-kit "+selector);
  const dress=()=>{
    const picker=document.querySelector(".stellar-wallets-kit");
    if(!picker)return;
    picker.setAttribute("role","dialog");picker.setAttribute("aria-modal","true");picker.setAttribute("aria-label","Choose a wallet");
    find("header div:first-child button")?.setAttribute("aria-label","Help or back");
    find("header div:last-child button")?.setAttribute("aria-label","Close");
    const rows=picker.querySelectorAll<HTMLElement>("li:not([tabindex])");
    for(const row of rows){row.tabIndex=0;row.setAttribute("role","button");}
    if(rows.length&&!picker.contains(document.activeElement))rows[0].focus({preventScroll:true});
  };
  const press=(event:KeyboardEvent)=>{
    const row=(event.target as Element).closest?.<HTMLElement>(".stellar-wallets-kit li");
    if(event.key==="Escape")find("header div:last-child button")?.click();
    else if(row&&(event.key==="Enter"||event.key===" ")){event.preventDefault();row.click();}
  };
  const observer=new MutationObserver(dress);
  observer.observe(document.body,{childList:true,subtree:true});
  document.addEventListener("keydown",press);
  if(page)page.inert=true;
  try{return await open();}
  finally{
    observer.disconnect();
    document.removeEventListener("keydown",press);
    if(page)page.inert=false;
    before?.focus({preventScroll:true});
  }
}
