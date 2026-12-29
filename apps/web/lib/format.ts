export const short=(address:string)=>address.slice(0,4)+"…"+address.slice(-4);
export const plural=(n:number,word:string)=>n+" "+word+(n===1?"":"s");
export const when=(ms:bigint|number)=>new Date(Number(ms)).toLocaleString("en-US",{month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});

export function timeLeft(ms:number){
  const minutes=Math.floor(ms/60000),hours=Math.floor(minutes/60),days=Math.floor(hours/24);
  if(ms<=0)return "Expired";
  if(!minutes)return "Under 1m left";
  if(!hours)return minutes+"m left";
  if(!days)return hours+"h"+(minutes%60?" "+minutes%60+"m":"")+" left";
  return days+"d"+(hours%24?" "+hours%24+"h":"")+" left";
}
