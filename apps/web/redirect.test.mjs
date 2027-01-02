import {test} from "node:test";
import assert from "node:assert/strict";
import {oldHostRedirect} from "./lib/redirect.ts";

test("the old host redirects to the same path on Handavi",()=>{
  const moved=oldHostRedirect(new Request("https://dropkey.funkchan.net/claim/12?from=qr"));
  assert.equal(moved.status,301);
  assert.equal(moved.headers.get("location"),"https://handavi.funkchan.net/claim/12?from=qr");
  assert.equal(oldHostRedirect(new Request("https://handavi.funkchan.net/claim/12")),undefined);
});
