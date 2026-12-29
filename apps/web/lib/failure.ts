// What people are told when something fails. Wallets, browsers and libraries word their errors as they
// like, and those texts can hold internals or be written to mislead. So only texts marked here are shown.
const mark=Symbol.for("dropkey.notice");
export type Failure={message:string;code?:string;hash?:string};
type Details={code?:string;hash?:string};
export const notice=(message:string,details:Details={})=>Object.assign(Error(message),details,{[mark]:true});
export const isNotice=(e:unknown):e is Error&Details=>e instanceof Error&&(e as {[mark]?:boolean})[mark]===true;

const passkeys:Record<string,string>={
  NotAllowedError:"No passkey was used. Try again whenever you are ready.",
  AbortError:"No passkey was used. Try again whenever you are ready.",
  NotSupportedError:"This browser can’t use passkeys. Open this page in Safari or Chrome and try again.",
  SecurityError:"This browser didn’t allow a passkey here. Open this page in Safari or Chrome and try again.",
  InvalidStateError:"This device already has that passkey. Sign in with it instead."
};
const account="This account can’t be opened on this device. Open Dropkey on the device you first claimed with.";
const accounts=["WalletProvenanceError","WalletOwnershipError","WalletCodeNotAcceptedError","WalletAmbiguousError"];

export function describe(e:unknown):Failure{
  // The passkey libraries wrap the browser's error, so its causes are checked too.
  for(let cause=e,depth=0;cause&&depth<5;cause=(cause as {cause?:unknown}).cause,depth++){
    if(isNotice(cause))return {message:cause.message,code:cause.code,hash:cause.hash};
    const {name,message}=cause as {name?:unknown;message?:unknown},text=typeof message==="string"?message:"";
    if(typeof name==="string"&&Object.hasOwn(passkeys,name))return {message:passkeys[name]};
    if(/timed out or was not allowed/.test(text))return {message:passkeys.NotAllowedError};
    if(/WebAuthn is not supported/.test(text))return {message:passkeys.NotSupportedError};
    if(accounts.includes(name as string))return {message:account};
    if(/failed to fetch|load failed|network ?error/i.test(text))return {message:"Dropkey couldn’t reach Stellar. Check your connection and try again."};
  }
  return {message:"Something went wrong. Reload the page and check before you try again."};
}
