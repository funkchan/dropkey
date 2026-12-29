import {test} from "node:test";
import assert from "node:assert/strict";
import {describe,notice} from "./lib/failure.ts";

const generic="Something went wrong. Reload the page and check before you try again.";
test("our own messages are shown with their code and transaction",()=>{
  assert.deepEqual(describe(notice("Ask the sender.",{code:"claim:3",hash:"ab"})),{message:"Ask the sender.",code:"claim:3",hash:"ab"});
  assert.equal(describe(Error("wrapped",{cause:notice("Ask the sender.")})).message,"Ask the sender.");
});
test("other errors never show their own text",()=>{
  const text="secret internals <b>at 0x1</b>";
  const named=(name,extra={})=>Object.assign(Error(text),{name,...extra});
  for(const e of [Error(text),{code:-1,message:text},text,null,undefined,7,named("TypeError"),{message:{toString:()=>text}},named("constructor"),named("Error",{code:"claim:5",hash:"ab"})])
    assert.deepEqual(describe(e),{message:generic});
  for(const name of ["NotAllowedError","AbortError","SecurityError","NotSupportedError","InvalidStateError","WalletProvenanceError","WalletOwnershipError","WalletCodeNotAcceptedError","WalletAmbiguousError"]){
    const {message}=describe(named(name));
    assert(message!==generic&&!message.includes(text),name);
    assert.equal(describe(Error(text,{cause:named(name)})).message,message,name+" inside another error");
  }
  assert.match(describe(TypeError("Failed to fetch https://internal")).message,/^Dropkey couldn’t reach Stellar/);
});
test("a circle of causes ends",()=>{
  const e=Error("x");e.cause=e;
  assert.equal(describe(e).message,generic);
});
