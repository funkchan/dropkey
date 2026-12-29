import type {Account} from "./api";

// WebAuthn allows credential IDs of up to 1023 bytes.
export const validCredential=(text:string)=>/^(?:[0-9a-f]{2}){16,1023}$/.test(text);

// The answer smart-account-kit expects from an indexer. How an account was created never changes,
// so a stored answer is current at every ledger.
export function lookupReply(credential:string,wasm:string,account?:Account){
  return {schema:2,complete:true,indexed_through_ledger:Number.MAX_SAFE_INTEGER,credentialId:credential,count:account?1:0,
    contracts:account?[{contract_id:account.contract,birth_wasm_hash:wasm,current_wasm_hash:wasm,creation_transaction_hash:account.hash,
      creation_ledger:account.ledger,derived_address:true,collision:false,incomplete:false}]:[]};
}
