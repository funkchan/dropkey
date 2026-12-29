// Only a note's hash is on-chain, and a payout's recipients are not on-chain at all. The sender's own
// browser remembers both, so links can be shown again in full. No key is ever stored.
type Memory={note:string;to?:string[]};
const name=(vault:string,id:bigint)=>"dropkey:"+vault+":"+id;

export function remember(vault:string,id:bigint,memory:Memory){
  try{localStorage.setItem(name(vault,id),JSON.stringify(memory));}catch{/* storage is off or full */}
}
export function recall(vault:string,id:bigint):Memory|undefined{
  try{return JSON.parse(localStorage.getItem(name(vault,id))??"null")??undefined;}catch{return undefined;}
}

// The wallet chosen in this tab, so a sender picks it once. Only its public address is kept.
export type Wallet={address:string;id:string};
export function connected():Wallet|undefined{
  try{return JSON.parse(sessionStorage.getItem("dropkey-wallet")??"null")??undefined;}catch{return undefined;}
}
export function keepWallet(wallet:Wallet){
  try{sessionStorage.setItem("dropkey-wallet",JSON.stringify(wallet));}catch{/* the picker opens again next time */}
}
