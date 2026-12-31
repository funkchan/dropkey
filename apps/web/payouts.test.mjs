import {test} from "node:test";
import assert from "node:assert/strict";
import {maxRows,parsePayouts,perApproval,validAddress} from "./payouts.ts";

const a="GA27KKD3YAUNXJPRYKSS3IEHDRRAG6K22IFAADGQ5NO2326PB3476VOC";
const b="CB6PJ34IN72YDGLVFJQ2ZRUCYSDTJKNLC7B7ZAN54KUVYFMYPZGH2RIS";
const c="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

test("addresses need a valid checksum",()=>{
  for(const address of [a,b,c])assert(validAddress(address));
  for(const address of [a.slice(0,-1)+"D",a.replace("K","L"),a.slice(1),a.toLowerCase(),""])assert(!validAddress(address));
});
test("accepts pasted lists and CSV files with a header",()=>{
  for(const text of [a+", 25\n"+b+", 40.5\n"+c+", 25","\uFEFFaddress,amount\r\n"+a+",25\r\n\r\n\""+b+"\",\"40.5\"\r\n"+c+",25\r\n",a+"\t25\n"+b+" 40.5\n"+c+";25"]){
    const list=parsePayouts(text);
    assert.deepEqual(list.problems,[]);
    assert.deepEqual(list.rows.map(r=>r.to),[a,b,c]);
    assert.equal(list.total,905000000n);
    assert.equal(list.approvals,1);
    assert.equal(parsePayouts(text,1).approvals,2);
  }
  assert.deepEqual(parsePayouts("").problems,[]);
});
test("a list needs one payment approval for every 25 different amounts",()=>{
  // Real checksummed addresses, so the count runs over a list the page would accept.
  const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const address=n=>{
    const bytes=[48,...Array(31).fill(0),n];
    let crc=0,bits=0,value=0,text="";
    for(const byte of bytes){crc^=byte<<8;for(let i=0;i<8;i++)crc=(crc&0x8000?crc<<1^0x1021:crc<<1)&0xffff;}
    for(const byte of [...bytes,crc&255,crc>>8]){value=(value<<8|byte)&0xffff;bits+=8;while(bits>=5){bits-=5;text+=alphabet[value>>bits&31];}}
    return text;
  };
  const approvals=(people,amount)=>{
    const list=parsePayouts(Array.from({length:people},(_,i)=>address(i)+","+amount(i)).join("\n"));
    assert.deepEqual(list.problems,[]);
    return list.approvals;
  };
  assert.equal(approvals(maxRows,()=>5),1);
  assert.equal(approvals(perApproval,i=>i+1),1);
  assert.equal(approvals(perApproval+1,i=>i+1),2);
  assert.equal(approvals(maxRows,i=>i+1),4);
});
test("reports each bad line without repeating a pasted secret",()=>{
  const secret="S"+"A".repeat(55);
  const {problems,rows}=parsePayouts([a+",25","nope,1",b+",0",b+",1.12345678",b+",1,000",b,a+",5",secret+",1"].join("\n"));
  assert.equal(rows.length,1);
  assert.deepEqual(problems.map(p=>p.match(/^Line (\d)/)[1]),["2","3","4","5","6","7","8"]);
  assert.match(problems[5],/already on line 1/);
  assert(!problems.join().includes(secret));
});
