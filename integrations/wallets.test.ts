import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync,readdirSync} from "node:fs";
import {walletIcon} from "./wallets.ts";

const icons=new URL("../apps/web/public/wallets/",import.meta.url);
const icon=(productId:string,productName=productId,productIcon="https://wallet.test/icon.png")=>walletIcon({productId,productName,productIcon});

test("wallet icons come from our own site or are inline",()=>{
  for(const file of readdirSync(icons))assert.equal(icon(file.replace(".png","")),"/wallets/"+file);
  assert(existsSync(new URL("."+icon("BitgetWallet").replace("/wallets",""),icons)));
  assert.equal(icon("new","New","data:image/png;base64,AA=="),"data:image/png;base64,AA==");
  assert.match(decodeURIComponent(icon("scopuly","Scopuly")),/^data:image\/svg\+xml,.*>S<\/text>/);
});
