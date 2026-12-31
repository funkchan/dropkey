import {quote} from "./money.ts";

export const maxRows=100;
// Each distinct amount is its own drop. Stellar allows 16 KB of events in a transaction, which 25 fit in and 30 do not.
export const perApproval=25;
export type Row={to:string;amount:bigint};
const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

// Stellar addresses are base32: a version byte, 32 bytes of data and a CRC16 checksum.
export function validAddress(text:string){
  if(!/^[GC][A-Z2-7]{55}$/.test(text))return false;
  const bytes:number[]=[];
  let bits=0,value=0;
  for(const letter of text){
    value=(value<<5|alphabet.indexOf(letter))&0xfff;bits+=5;
    if(bits>=8){bits-=8;bytes.push(value>>bits&255);}
  }
  let crc=0;
  for(const byte of bytes.slice(0,33)){
    crc^=byte<<8;
    for(let i=0;i<8;i++)crc=(crc&0x8000?crc<<1^0x1021:crc<<1)&0xffff;
  }
  return bytes[33]===(crc&255)&&bytes[34]===crc>>8;
}

export function addressProblem(to:string){
  if(/^S[A-Z2-7]{55}$/.test(to))return "this is a secret key. Remove it and use the public address.";
  if(/^M[A-Z2-7]{68}$/.test(to))return "muxed addresses are not supported. Use the G address.";
  if(!validAddress(to))return "the address is not a valid Stellar address.";
}

function problem(to:string,amount:string|undefined,columns:number){
  const wrong=addressProblem(to);
  if(wrong)return wrong;
  if(columns!==2||!amount)return "use one address and one amount, without thousands separators.";
  if(!quote(amount,"1"))return "the amount must be positive, with up to 7 decimals.";
}

export function parsePayouts(text:string,each=perApproval){
  const rows:Row[]=[],problems:string[]=[];
  const seen=new Map<string,number>();
  text.replace(/^\uFEFF/,"").split(/\r\n?|\n/).forEach((line,i)=>{
    const cells=line.trim().split(/\s*[,;\t]\s*|\s+/).map(cell=>cell.replace(/^"(.*)"$/,"$1"));
    if(!cells[0]&&cells.length===1)return;
    if(!rows.length&&!problems.length&&/^(address|recipient|destination|to|wallet)$/i.test(cells[0]))return;
    const [to,amount]=cells;
    const first=seen.get(to);
    const reason=problem(to,amount,cells.length)??(first&&"this address is already on line "+first+". Combine the two amounts.");
    if(reason){problems.push("Line "+(i+1)+": "+reason);return;}
    seen.set(to,i+1);
    rows.push({to,amount:quote(amount,"1")!.amount});
  });
  if(rows.length>maxRows)problems.push("Up to "+maxRows+" recipients at a time. This list has "+rows.length+".");
  return {rows,problems,total:rows.reduce((sum,row)=>sum+row.amount,0n),approvals:Math.ceil(new Set(rows.map(row=>row.amount)).size/each)};
}
