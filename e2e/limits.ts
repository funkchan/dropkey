// Bursts the relay with empty requests, which it never sponsors. Each request opens its own
// connection, because reused connections reach one machine and hide a limit that is not shared.
import http from "node:http";
import https from "node:https";
import {base,check,issues} from "./harness.ts";

const url=new URL("/api/channels",base);
const post=(origin=base)=>new Promise<number>((resolve,reject)=>{
  const request=(url.protocol==="https:"?https:http).request(url,{method:"POST",agent:false,
    headers:{origin,"content-type":"application/json","content-length":"2"}},response=>{response.resume();resolve(response.statusCode??0);});
  request.on("error",reject);
  request.end("{}");
});
const count=(codes:number[])=>Object.fromEntries([...new Set(codes)].map(c=>[c,codes.filter(x=>x===c).length]));
const minute=()=>new Promise(resolve=>setTimeout(resolve,61000));

check(await post("https://example.com")===403,"another origin is refused");
await minute();
const series:number[]=[];
for(let i=0;i<50;i++)series.push(await post());
console.log("one at a time",count(series));
check(series.indexOf(429)===30&&series.slice(30).every(c=>c===429),"one at a time, exactly 30 pass and the rest get 429");
await minute();
const burst=await Promise.all(Array.from({length:80},()=>post()));
console.log("all at once",count(burst));
check(burst.filter(c=>c===400).length===30&&burst.filter(c=>c===429).length===50,"all at once, exactly 30 of 80 pass");
await minute();
check(await post()===400,"requests are accepted again after a minute");
process.exitCode=issues.length?1:0;
