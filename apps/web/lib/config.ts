import type {Config} from "./api";

export const config:Config={
  vault:process.env.NEXT_PUBLIC_DROP_VAULT||"",
  batch:process.env.NEXT_PUBLIC_DROP_BATCH||"",
  tokens:Object.fromEntries(Object.entries({
    XLM:process.env.NEXT_PUBLIC_XLM, USDC:process.env.NEXT_PUBLIC_USDC, EURC:process.env.NEXT_PUBLIC_EURC
  }).filter((pair):pair is [string,string]=>!!pair[1])),
  wasm:process.env.NEXT_PUBLIC_ACCOUNT_WASM||"",
  verifier:process.env.NEXT_PUBLIC_WEBAUTHN_VERIFIER||"",
  appUrl:process.env.NEXT_PUBLIC_APP_URL||""
};
export const assetName=(id:string)=>Object.keys(config.tokens).find(k=>config.tokens[k]===id)??id;
