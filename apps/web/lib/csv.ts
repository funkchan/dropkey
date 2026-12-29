import {display} from "../money";
import type {Payment} from "./api";

export function download(payments:Omit<Payment,"hash">[],asset:string){
  const csv=["address,amount,asset,drop,link",...payments.map(p=>[p.to,display(p.amount).replace(/,/g,""),asset,p.id,p.url].join(","))].join("\n");
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([csv+"\n"],{type:"text/csv"}));
  link.download="dropkey-payout-links.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}
