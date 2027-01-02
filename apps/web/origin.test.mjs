import {test} from "node:test";
import assert from "node:assert/strict";
import {appOrigin} from "./lib/origin.ts";

test("links use the configured public URL, whatever host served the page",()=>{
  for(const current of ["https://handavi.example.workers.dev/","http://localhost:3000/","https://handavi.funkchan.net/claim/1"])
    assert.equal(appOrigin("https://handavi.funkchan.net/",current),"https://handavi.funkchan.net");
});
test("only localhost may fall back to the request host",()=>{
  assert.equal(appOrigin("","http://localhost:3001/claim/4"),"http://localhost:3001");
  for(const current of ["https://handavi.funkchan.net/","https://localhost.evil.test/","http://192.168.1.4:3000/"])
    assert.throws(()=>appOrigin("",current),/NEXT_PUBLIC_APP_URL/);
});
