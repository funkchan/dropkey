import {test,type TestContext} from "node:test";
import {generateKeyPairSync,sign} from "node:crypto";
import assert from "node:assert/strict";
import {Buffer} from "node:buffer";
import {Address,xdr} from "@stellar/stellar-sdk";
import {Keypair,hash,server} from "./chain.ts";
import {accountAddress,created,credentialOf,findAccount,provenAccount} from "./directory.ts";

const id=Buffer.from("0123456789abcdef0123456789abcdef","hex"),credential=id.toString("hex");
const contract=accountAddress(id),transaction="a".repeat(64);
const returned=(address:string)=>({status:"SUCCESS",ledger:7,returnValue:Address.fromString(address).toScVal()});

test("the credential ID is read from the account's first signer",()=>{
  const signer=xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("External"),Address.fromString(contract).toScVal(),xdr.ScVal.scvBytes(Buffer.concat([Buffer.alloc(65,4),id]))]);
  assert.equal(credentialOf([xdr.ScVal.scvVec([signer]),xdr.ScVal.scvMap([])]),credential);
  for(const args of [[],[xdr.ScVal.scvVec([])],[xdr.ScVal.scvU32(1)]])assert.equal(credentialOf(args),undefined);
});
test("only the transaction that created this account is recorded",async t=>{
  const other=Address.contract(Buffer.alloc(32,9)).toString();
  let value=contract;
  t.mock.method(server,"getTransaction",async()=>returned(value));
  assert.deepEqual(await created(contract,transaction),{contract,hash:transaction,ledger:7});
  value=other;
  assert.equal(await created(contract,transaction),undefined);
});
test("an account that was never stored is found from its first event",async t=>{
  const starts:number[]=[];
  t.mock.method(server,"getTransaction",async()=>returned(contract));
  t.mock.method(server,"getHealth",async()=>({oldestLedger:1000,latestLedger:50000}));
  t.mock.method(server,"getEvents",async({startLedger}:{startLedger:number})=>{starts.push(startLedger);return {events:starts.length===3?[{txHash:transaction}]:[]};});
  assert.deepEqual(await findAccount(contract),{contract,hash:transaction,ledger:7});
  assert.deepEqual(starts,[1010,11000,20990]);
});

const origin="https://dropkey.test",challenge="c2VydmVyLWNoYWxsZW5nZQ",verifier=Address.contract(Buffer.alloc(32,3)).toString();
const code=Buffer.from("account code"),config={wasm:Buffer.from(hash(code)).toString("hex"),verifier};
const pair=()=>generateKeyPairSync("ec",{namedCurve:"P-256"});
const point=(key:ReturnType<typeof pair>)=>key.publicKey.export({format:"der",type:"spki"}).subarray(-65);
const passkey=pair();
type Changes={challenge?:string;origin?:string;rpId?:string;flags?:number;key?:ReturnType<typeof pair>;credential?:Buffer;type?:string};
function assertion(c:Changes={}){
  const client=Buffer.from(JSON.stringify({type:c.type??"webauthn.get",challenge:c.challenge??challenge,origin:c.origin??origin,crossOrigin:false}));
  const data=Buffer.concat([hash(Buffer.from(c.rpId??"dropkey.test")),Buffer.from([c.flags??5,0,0,0,0])]);
  const signature=sign("sha256",Buffer.concat([data,hash(client)]),(c.key??passkey).privateKey);
  const own=(c.credential??id).toString("base64url");
  return {id:own,rawId:own,type:"public-key",clientExtensionResults:{},
    response:{clientDataJSON:client.toString("base64url"),authenticatorData:data.toString("base64url"),signature:signature.toString("base64url")}};
}
function chainWith(t:TestContext,{exists=true,wasm=code,signer=verifier}={}){
  let reads=0;
  const entry=xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("External"),Address.fromString(signer).toScVal(),xdr.ScVal.scvBytes(Buffer.concat([point(passkey),id]))]);
  const rule=xdr.ScVal.scvMap([new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol("signers"),val:xdr.ScVal.scvVec([entry])})]);
  t.mock.method(server,"getLedgerEntries",async()=>{reads++;return {entries:exists?[{}]:[]};});
  t.mock.method(server,"getContractWasmByContractId",async()=>wasm);
  t.mock.method(server,"simulateTransaction",async()=>({result:{auth:[],retval:rule},transactionData:{},latestLedger:1}));
  return ()=>reads;
}
test("a passkey that signed the server's challenge proves its account",async t=>{
  chainWith(t);
  assert.equal(await provenAccount(assertion(),challenge,origin,config),contract);
});
test("another challenge, site, key, passkey or an unverified user proves nothing",async t=>{
  const reads=chainWith(t);
  const early:Changes[]=[{challenge:"b3RoZXI"},{origin:"https://evil.test"},{rpId:"evil.test"},{flags:1},{flags:0},{type:"webauthn.create"},{credential:Buffer.alloc(8,1)}];
  for(const change of early)assert.equal(await provenAccount(assertion(change),challenge,origin,config),undefined,JSON.stringify(change));
  for(const junk of [undefined,null,{},"x",{id:"x",response:{}}])assert.equal(await provenAccount(junk,challenge,origin,config).catch(()=>undefined),undefined);
  assert.equal(reads(),0,"these cost no request to Stellar");
  assert.equal(await provenAccount(assertion({key:pair()}),challenge,origin,config),undefined,"a credential ID without its key");
  assert.equal(await provenAccount(assertion({credential:Buffer.alloc(32,8)}),challenge,origin,config),undefined,"a passkey that is not a signer");
});
test("an account that is missing, runs other code or uses another verifier is not proven",async t=>{
  for(const state of [{exists:false},{wasm:Buffer.from("other")},{signer:contract}]){
    chainWith(t,state);
    assert.equal(await provenAccount(assertion(),challenge,origin,config),undefined);
    t.mock.restoreAll();
  }
});
test("the address matches the one the passkey library derives",async()=>{
  const {deriveContractAddress,DEFAULT_DEPLOYER_PUBLIC_KEY}=await import(new URL("./node_modules/smart-account-kit/dist/utils.js",import.meta.url).href);
  const {network}=await import("./chain.ts");
  for(const bytes of [id,Buffer.from(Keypair.random().rawPublicKey())])assert.equal(accountAddress(bytes),deriveContractAddress(bytes,DEFAULT_DEPLOYER_PUBLIC_KEY,network));
});
