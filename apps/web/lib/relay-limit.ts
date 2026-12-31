export type Hit=[visitor:string,at:number];
export type Limiter={allow(visitor:string,each?:number,total?:number):boolean|Promise<boolean>};

// Counts sponsored requests over the last minute. One visitor cannot use up the shared allowance.
// Returns the hits to remember, or null when the request is over a limit.
export function admit(hits:Hit[],visitor:string,now:number,each=30,total=60):Hit[]|null{
  const recent=hits.filter(([,at])=>now-at<60000);
  const own=recent.filter(([who])=>who===visitor).length;
  return own>=each||recent.length>=total?null:[...recent,[visitor,now]];
}

// Local `next start` has a single process and visitor. On Workers, RelayLimiter in worker.mjs does this.
export function localLimiter():Limiter{
  let hits:Hit[]=[];
  return {allow(visitor,each=60,total=60){
    const next=admit(hits,visitor,Date.now(),each,total);
    if(next)hits=next;
    return !!next;
  }};
}

// Challenges a passkey may still answer, with the time each one ends. Asking for one uses it up.
export type Open=Record<string,number>;
export const issue=(open:Open,challenge:string,now:number):Open=>
  ({...Object.fromEntries(Object.entries(open).filter(([,ends])=>ends>now)),[challenge]:now+120000});
export function redeem(open:Open,challenge:string,now:number):{open:Open;valid:boolean}{
  const {[challenge]:ends,...rest}=open;
  return {open:rest,valid:ends>now};
}
export const newChallenge=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");

// Fees booked for wallet claims today, in stroops, and the transactions already sent. Those expire within a
// minute, so ten minutes of memory is enough.
export type Book={day:string;spent:number;sent:[hash:string,at:number][]};
export const dailyFees=100_000_000;
export function reserve(book:Book|undefined,hash:string,fee:number,now:number,limit=dailyFees):{book:Book;answer:"ok"|"repeated"|"spent"}{
  const day=new Date(now).toISOString().slice(0,10);
  const spent=book?.day===day?book.spent:0,sent=(book?.sent??[]).filter(([,at])=>now-at<600000);
  if(sent.some(([h])=>h===hash))return {book:{day,spent,sent},answer:"repeated"};
  if(spent+fee>limit)return {book:{day,spent,sent},answer:"spent"};
  return {book:{day,spent:spent+fee,sent:[...sent,[hash,now]]},answer:"ok"};
}
