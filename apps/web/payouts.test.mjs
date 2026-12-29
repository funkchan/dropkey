import {test} from "node:test";
import assert from "node:assert/strict";
import {parsePayouts,validAddress} from "./payouts.ts";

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
    assert.equal(list.approvals,2);
  }
  assert.deepEqual(parsePayouts("").problems,[]);
});
test("reports each bad line without repeating a pasted secret",()=>{
  const secret="S"+"A".repeat(55);
  const {problems,rows}=parsePayouts([a+",25","nope,1",b+",0",b+",1.12345678",b+",1,000",b,a+",5",secret+",1"].join("\n"));
  assert.equal(rows.length,1);
  assert.deepEqual(problems.map(p=>p.match(/^Line (\d)/)[1]),["2","3","4","5","6","7","8"]);
  assert.match(problems[5],/already on line 1/);
  assert(!problems.join().includes(secret));
});
