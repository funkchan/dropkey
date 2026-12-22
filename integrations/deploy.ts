import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {Asset,BASE_FEE,Operation} from "@stellar/stellar-sdk";
import {Address,TransactionBuilder,addr,network,read,server,submit,xdr} from "./chain.ts";

// For hosts where the native CLI transport cannot reach RPC. Keep signing local.
const [file,creator,alias]=process.argv.slice(2);
assert.equal((await server.getNetwork()).passphrase,network);
const native=Asset.native().contractId(network);
assert.equal(await read(native,"decimals"),7);
const code=readFileSync(file);
const wasmHash=createHash("sha256").update(code).digest();
async function broadcast(op:xdr.Operation){
  const source=await server.getAccount(creator);
  const tx=await server.prepareTransaction(new TransactionBuilder(source,{fee:BASE_FEE,networkPassphrase:network})
    .addOperation(op).setTimeout(180).build());
  const envelope=execFileSync("stellar",["tx","sign","--network","testnet","--sign-with-key",alias],
    {input:tx.toXdr(),encoding:"utf8"}).trim();
  const signed=TransactionBuilder.fromXdr(envelope,network);
  assert.deepEqual(signed.hash(),tx.hash());
  const result=await submit(signed);
  console.log(result.hash);
  return result;
}
await broadcast(Operation.uploadContractWasm({wasm:code}));
const result=await broadcast(Operation.createCustomContract({address:new Address(creator),wasmHash,
  constructorArgs:[xdr.ScVal.scvVec([addr(native)])]}));
assert.equal(typeof result.value,"string");
console.log(result.value);
