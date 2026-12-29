import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync,readdirSync} from "node:fs";
import {walletIcon} from "./wallets.ts";

const icons=new URL("../apps/web/public/wallets/",import.meta.url);
const icon=(productId:string,productName=productId,productIcon="https://wallet.test/icon.png")=>walletIcon({productId,productName,productIcon});

test("wallet icons come from our own site or are inline",()=>{
  for(const file of readdirSync(icons))assert.equal(icon(file.replace(".png","")),"/wallets/"+file);
  assert(existsSync(new URL("."+icon("BitgetWallet").replace("/wallets",""),icons)));
  for(const kind of ["png","jpeg","webp","gif"])assert.equal(icon("new","New","data:image/"+kind+";base64,AA=="),"data:image/"+kind+";base64,AA==");
});
test("any other icon is replaced by our own",()=>{
  assert(existsSync(new URL("other.png",icons)));
  for(const source of ["https://wallet.test/icon.png","data:image/svg+xml,<svg/>","data:image/svg+xml;base64,AA==","data:image/png,AA","data:text/html;base64,AA==",
    "data:image/png;base64,AA==\"><script>"," data:image/png;base64,AA==","DATA:image/svg+xml;base64,AA==","javascript:alert(1)",""])assert.equal(icon("new","New",source),"/wallets/other.png",source);
});
