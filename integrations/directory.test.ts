import {test} from "node:test";
import assert from "node:assert/strict";
import {Buffer} from "node:buffer";
import {Address,xdr} from "@stellar/stellar-sdk";
import {IndexerClient} from "smart-account-kit";
import {lookupReply,validCredential} from "../apps/web/lib/lookup.ts";
import {Keypair,server} from "./chain.ts";
import {accountAddress,created,credentialOf,findAccount} from "./directory.ts";

const id=Buffer.from("0123456789abcdef0123456789abcdef","hex"),credential=id.toString("hex");
const contract=accountAddress(id),transaction="a".repeat(64),wasm="c".repeat(64);
const returned=(address:string)=>({status:"SUCCESS",ledger:7,returnValue:Address.fromString(address).toScVal()});

test("the credential ID is read from the account's first signer",()=>{
  const signer=xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("External"),Address.fromString(contract).toScVal(),xdr.ScVal.scvBytes(Buffer.concat([Buffer.alloc(65,4),id]))]);
  assert.equal(credentialOf([xdr.ScVal.scvVec([signer]),xdr.ScVal.scvMap([])]),credential);
  for(const args of [[],[xdr.ScVal.scvVec([])],[xdr.ScVal.scvU32(1)]])assert.equal(credentialOf(args),undefined);
});
test("only the transaction that created this passkey's account is recorded",async t=>{
  const other=Address.contract(Buffer.alloc(32,9)).toString();
  let value=contract;
  t.mock.method(server,"getTransaction",async()=>returned(value));
  assert.deepEqual(await created(credential,transaction),{contract,hash:transaction,ledger:7});
  value=other;
  assert.equal(await created(credential,transaction),undefined);
});
test("an account that was never stored is found from its first event",async t=>{
  const starts:number[]=[];
  let exists=true;
  t.mock.method(server,"getTransaction",async()=>returned(contract));
  t.mock.method(server,"getLedgerEntries",async()=>({entries:exists?[{}]:[]}));
  t.mock.method(server,"getHealth",async()=>({oldestLedger:1000,latestLedger:50000}));
  t.mock.method(server,"getEvents",async({startLedger}:{startLedger:number})=>{starts.push(startLedger);return {events:starts.length===3?[{txHash:transaction}]:[]};});
  assert.deepEqual(await findAccount(credential),{contract,hash:transaction,ledger:7});
  assert.deepEqual(starts,[1010,11000,20990]);
  exists=false;starts.length=0;
  assert.equal(await findAccount(credential),undefined);
  assert.equal(starts.length,0,"an unknown passkey costs one read");
});
test("the passkey library accepts the lookup's answer",async t=>{
  let account:{contract:string;hash:string;ledger:number}|undefined={contract,hash:transaction,ledger:7};
  const urls:string[]=[];
  t.mock.method(globalThis,"fetch",async(url:string)=>{urls.push(String(url));return Response.json(lookupReply(credential,wasm,account));});
  const indexer=new IndexerClient({baseUrl:"https://dropkey.test"});
  const found=await indexer.lookupWalletCandidates(credential);
  assert.equal(found.complete,true);
  assert.deepEqual(found.candidates,[{contractId:contract,birthWasmHash:wasm,currentWasmHash:wasm,creationTransactionHash:transaction,creationLedger:7,derivedAddress:true,collision:false}]);
  account=undefined;
  const none=await indexer.lookupWalletCandidates(credential);
  assert.equal(none.complete,true);
  assert.equal(none.candidates.length,0);
  assert.deepEqual(new Set(urls),new Set(["https://dropkey.test/api/lookup/"+credential]));
});
test("the address matches the one the passkey library derives",async()=>{
  const {deriveContractAddress,DEFAULT_DEPLOYER_PUBLIC_KEY}=await import(new URL("./node_modules/smart-account-kit/dist/utils.js",import.meta.url).href);
  const {network}=await import("./chain.ts");
  for(const bytes of [id,Buffer.from(Keypair.random().rawPublicKey())])assert.equal(accountAddress(bytes),deriveContractAddress(bytes,DEFAULT_DEPLOYER_PUBLIC_KEY,network));
});
test("only plausible credential IDs are looked up",()=>{
  assert(validCredential(credential));
  for(const text of ["","ab",credential+"a",credential.toUpperCase(),"../"+credential,"ab".repeat(1024)])assert(!validCredential(text));
});
