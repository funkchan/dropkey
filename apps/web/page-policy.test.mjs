import {test} from "node:test";
import assert from "node:assert/strict";
import {pageHeaders} from "./lib/page-policy.ts";

test("pages run only their own scripts and reach only Stellar and the relay",()=>{
  const headers=pageHeaders("abc","https://dropkey.test");
  const policy=Object.fromEntries(headers["Content-Security-Policy"].split("; ").map(rule=>[rule.slice(0,rule.indexOf(" ")),rule.slice(rule.indexOf(" ")+1)]));
  assert.equal(policy["default-src"],"'none'");
  assert.equal(policy["script-src"],"'self' 'nonce-abc'");
  assert.deepEqual(policy["connect-src"].split(" "),["https://soroban-testnet.stellar.org","https://horizon-testnet.stellar.org","https://dropkey.test/api/channels","https://dropkey.test/api/claims","https://dropkey.test/api/lookup/"]);
  assert.equal(policy["style-src"],"'self' 'nonce-abc'");
  assert.equal(policy["font-src"],"'self'");
  assert(!/unsafe|googleapis|gstatic/.test(headers["Content-Security-Policy"]));
  assert.equal(policy["img-src"],"'self' data:");
  assert(!headers["Content-Security-Policy"].includes("cloudflareinsights"));
  assert.equal(headers["Referrer-Policy"],"no-referrer");
});
