import {test} from "node:test";
import assert from "node:assert/strict";
import {read,server,u32,xdr} from "./chain.ts";

const vault="CB6PJ34IN72YDGLVFJQ2ZRUCYSDTJKNLC7B7ZAN54KUVYFMYPZGH2RIS";
test("a read is repeated while the RPC server is busy, and only then",async t=>{
  let calls=0,failure="preflight queue full; retry later";
  t.mock.method(server,"simulateTransaction",async()=>{
    if(++calls<3)throw {code:-32000,message:failure};
    return {result:{auth:[],retval:xdr.ScVal.scvU32(7)},transactionData:{},latestLedger:1};
  });
  assert.equal(await read(vault,"count",u32(0)),7);
  assert.equal(calls,3);
  calls=0;failure="invalid request";
  await assert.rejects(read(vault,"count",u32(0)),{message:failure});
  assert.equal(calls,1);
});
