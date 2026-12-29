import {chromium,firefox,webkit,type Browser,type BrowserContext,type BrowserType,type Page} from "playwright";
import {mkdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {Keypair,TransactionBuilder,hash,network,read} from "../integrations/chain.ts";

export const base=process.env.BASE_URL||"http://localhost:3001";
export const out=new URL("../docs/screenshots/",import.meta.url).pathname;
mkdirSync(out,{recursive:true});
const jsQR=createRequire(import.meta.url)("jsqr");
const {PNG}=createRequire(import.meta.url)("pngjs");
const QRCode=createRequire(new URL("../integrations/package.json",import.meta.url))("qrcode");

// Claim ids and link keys stay out of logs and result files.
export const clean=(text:string)=>text.replace(/S[A-Z2-7]{55}/g,"[secret]").replace(/\/claim\/\w+/g,"/claim/[id]");
export const issues:string[]=[];
export const note=(kind:string,text:string)=>{
  const line=kind+": "+clean(text);
  if(!issues.includes(line)){issues.push(line);console.log("  !",line);}
};
export function check(ok:unknown,label:string){
  console.log(ok?"  ✓":"  ✗",clean(label));
  if(!ok)note("FAILED",label);
}

// BROWSER=webkit or firefox runs pages in Safari's or Firefox's engine. Virtual passkeys need Chromium.
export const launch=()=>({chromium,firefox,webkit}[process.env.BROWSER||"chromium"] as BrowserType).launch();

// Records everything the pages of a context send, to prove where a link's private key goes.
export function record(context:BrowserContext){
  const sent:{url:string;text:string}[]=[];
  context.on("request",r=>{sent.push({url:r.url(),text:[r.url(),JSON.stringify(r.headers()),r.postData()??""].join("\n")});});
  return sent;
}

// `asked` lists what the wallet was asked to approve. `mute` stands for wallets that cannot sign messages.
// `broken` is an error text the wallet reports instead of signing.
export type Wallet={key:Keypair;reject?:boolean;broken?:string;mute?:boolean;asked?:string[]};
// Every page reports console errors, uncaught exceptions and failed same-origin requests.
export async function open(browser:Browser,options:{wallet?:Wallet}={}){
  const context=await browser.newContext({viewport:{width:1440,height:900},permissions:process.env.BROWSER?[]:["clipboard-read","clipboard-write"]});
  if(options.wallet)await installWallet(context,options.wallet);
  const page=await context.newPage();
  page.on("pageerror",e=>note("pageerror",new URL(page.url()).pathname+" "+e.message));
  page.on("console",m=>{if(m.type()==="error")note(/Content[- ]Security[- ]Policy/i.test(m.text())?"FAILED":"console",new URL(page.url()).pathname+" "+m.text()+" "+(m.location().url||""));});
  page.on("dialog",d=>void d.accept());
  return {context,page};
}

// Stand-in for the wallet browser extension. It answers the extension's window messages.
// The throwaway testnet key stays in this Node process and signs real transactions.
async function installWallet(context:BrowserContext,wallet:Wallet){
  await context.exposeFunction("e2eSign",(xdr:string)=>{
    if(wallet.broken)return {code:-1,message:wallet.broken};
    if(wallet.reject)return {code:-4,message:"The user rejected this request."};
    wallet.asked?.push("transaction");
    const tx=TransactionBuilder.fromXdr(xdr,network);
    tx.sign(wallet.key);
    return tx.toXdr();
  });
  await context.exposeFunction("e2eSignMessage",(text:string)=>{
    if(wallet.mute)return {code:-3,message:"This wallet does not sign messages."};
    if(wallet.reject)return {code:-4,message:"The user rejected this request."};
    wallet.asked?.push("message");
    return Buffer.from(wallet.key.sign(hash(Buffer.from("Stellar Signed Message:\n"+text)))).toString("base64");
  });
  await context.addInitScript(({address,passphrase})=>{
    window.addEventListener("message",async event=>{
      const request=event.data;
      if(event.source!==window||request?.source!=="FREIGHTER_EXTERNAL_MSG_REQUEST")return;
      const reply:Record<string,unknown>={isConnected:true,isAllowed:true,publicKey:address,
        networkDetails:{network:"TESTNET",networkName:"Test Net",networkUrl:"https://horizon-testnet.stellar.org",networkPassphrase:passphrase}};
      if(request.type==="SUBMIT_TRANSACTION"){
        const signed=await (window as unknown as {e2eSign(x:string):Promise<string|object>}).e2eSign(request.transactionXdr);
        Object.assign(reply,typeof signed==="string"?{signedTransaction:signed,signerAddress:address}:{apiError:signed});
      }
      if(request.type==="SUBMIT_BLOB"){
        const signed=await (window as unknown as {e2eSignMessage(x:string):Promise<string|object>}).e2eSignMessage(request.blob);
        Object.assign(reply,typeof signed==="string"?{signedBlob:signed,signerAddress:address}:{apiError:signed});
      }
      window.postMessage({source:"FREIGHTER_EXTERNAL_MSG_RESPONSE",messagedId:request.messageId,...reply},location.origin);
    });
  },{address:wallet.key.publicKey(),passphrase:network});
}

export async function authenticator(context:BrowserContext,page:Page){
  const cdp=await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const {authenticatorId}=await cdp.send("WebAuthn.addVirtualAuthenticator",{options:{
    protocol:"ctap2",transport:"internal",hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true,hasPrf:true
  }});
  return {
    verify:(isUserVerified:boolean)=>cdp.send("WebAuthn.setUserVerified",{authenticatorId,isUserVerified}),
    // Copies a passkey here, as iCloud Keychain or Google Password Manager does between devices.
    sync:(credential:Awaited<ReturnType<typeof cdp.send<"WebAuthn.getCredentials">>>["credentials"][number])=>cdp.send("WebAuthn.addCredential",{authenticatorId,credential}),
    credentials:async()=>(await cdp.send("WebAuthn.getCredentials",{authenticatorId})).credentials
  };
}

// Resolves once an action has ended and said what happened.
export const settled=(page:Page)=>page.waitForFunction(()=>{
  const status=[...document.querySelectorAll("[role=status]")].map(e=>e.textContent).join("");
  return document.querySelector("[role=alert]")&&!/…/.test(status);
},undefined,{timeout:90000});

const sizes={mobile:{width:390,height:844},desktop:{width:1440,height:900}};
export const shots:string[]=[];
export async function shoot(page:Page,name:string){
  await page.setViewportSize({width:320,height:700});
  const wide=await page.evaluate(()=>document.documentElement.scrollWidth-320);
  if(wide>0)note("FAILED",name+" overflows at 320px by "+wide+"px");
  for(const [label,size] of Object.entries(sizes)){
    await page.setViewportSize(size);
    await page.waitForTimeout(450);
    const extra=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    if(extra>0)note("overflow",name+" "+label+" by "+extra+"px");
    const broken=await page.evaluate(()=>[...document.images].filter(i=>i.complete&&!i.naturalWidth).map(i=>i.src));
    for(const src of broken)note("broken image",name+" "+src);
    const file=name+"-"+label+".png";
    await page.screenshot({path:out+file,fullPage:true});
    shots.push(file);
  }
}

export function decode(dataUrl:string):string|undefined{
  const png=PNG.sync.read(Buffer.from(dataUrl.split(",")[1],"base64"));
  return jsQR(new Uint8ClampedArray(png.data),png.width,png.height)?.data;
}

// Screenshots get a link and QR code that contain neither the private key nor the claim id.
export async function redact(page:Page,link:string){
  const safe=base+"/claim/example";
  const qr=await QRCode.toDataURL(safe,{width:512,margin:4,color:{dark:"#0f172a",light:"#faf9f6"}});
  await page.evaluate(({link,safe,qr})=>{
    for(const a of document.querySelectorAll("a"))if(a.href===link)a.href=safe;
    for(const i of document.querySelectorAll("img"))if(i.src.startsWith("data:"))i.src=qr;
  },{link,safe,qr});
}

export const vaultId=JSON.parse(readFileSync(new URL("../deployments/testnet.json",import.meta.url),"utf8"));

// Buys testnet stablecoins on the Stellar order book, so no faucet or captcha is needed.
export async function buy(key:Keypair,code:string,amount:string){
  const {Asset,Horizon,Operation}=await import(import.meta.resolve("../integrations/node_modules/@stellar/stellar-sdk/lib/esm/index.js"));
  const horizon=new Horizon.Server("https://horizon-testnet.stellar.org");
  const [,issuer]=String(await read(vaultId.tokens[code],"name")).split(":");
  const wanted=new Asset(code,issuer);
  const {records:[route]}=await horizon.strictReceivePaths([Asset.native()],wanted,amount).call();
  if(!route)throw Error("No "+code+" for sale on testnet");
  const path=route.path.map((a:{asset_type:string;asset_code:string;asset_issuer:string})=>a.asset_type==="native"?Asset.native():new Asset(a.asset_code,a.asset_issuer));
  const tx=new TransactionBuilder(await horizon.loadAccount(key.publicKey()),{fee:"10000",networkPassphrase:network})
    .addOperation(Operation.changeTrust({asset:wanted}))
    .addOperation(Operation.pathPaymentStrictReceive({sendAsset:Asset.native(),sendMax:"500",destination:key.publicKey(),destAsset:wanted,destAmount:amount,path}))
    .setTimeout(60).build();
  tx.sign(key);
  await horizon.submitTransaction(tx);
}
