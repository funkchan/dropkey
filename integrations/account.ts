import type {SmartAccountKit,StorageAdapter,StoredCredential} from "smart-account-kit";
import {notice} from "../apps/web/lib/failure.ts";

type Kit={
  connectWallet:SmartAccountKit["connectWallet"];
  createWallet:SmartAccountKit["createWallet"];
  credentials:Pick<SmartAccountKit["credentials"],"getPending"|"deploy"|"sync">;
};
export type Birth={hash:string;ledger:number};
const failed="Your passkey account could not be set up on Stellar. Try again in a minute. Your passkey is saved and will be reused.";

// The passkey is saved before its account is deployed. If deployment fails, the next attempt must
// finish that account, because registering again would leave a second passkey on the device.
export async function unfinished(kit:Kit):Promise<StoredCredential|undefined>{
  const pending=(await kit.credentials.getPending()).filter(c=>c.isPrimary!==false);
  return pending.sort((a,b)=>b.createdAt-a.createdAt)[0];
}

export async function resume(kit:Kit,storage:Pick<StorageAdapter,"update">,credential:StoredCredential,birth:(contract:string)=>Promise<Birth|undefined>){
  // The deployment may have landed even though the reply was lost.
  const landed=await birth(credential.contractId);
  if(landed)await storage.update(credential.credentialId,{deploymentStatus:"deployed",deploymentError:undefined,
    creationTransactionHash:landed.hash,creationLedger:landed.ledger});
  else{
    const {submitResult}=await kit.credentials.deploy(credential.credentialId,{autoSubmit:true}).catch(()=>({submitResult:undefined}));
    if(!submitResult?.success){
      await kit.credentials.sync(credential.credentialId);
      throw notice(failed);
    }
  }
  const connected=await kit.connectWallet({credentialId:credential.credentialId});
  if(!connected)throw notice(failed);
  return connected.contractId;
}

export async function openAccount(kit:Kit,storage:Pick<StorageAdapter,"update">,birth:(contract:string)=>Promise<Birth|undefined>){
  const pending=await unfinished(kit);
  // "occupied" means the account exists. Without its creation record it cannot be verified, so start over.
  if(pending&&(pending.deploymentStatus!=="occupied"||await birth(pending.contractId)))return resume(kit,storage,pending,birth);
  let problem:unknown;
  try{
    const created=await kit.createWallet("Dropkey","Dropkey Testnet",{autoSubmit:true});
    if(created.submitResult?.success)return created.contractId;
  }catch(e){problem=e;}
  // The sponsor can be slow, so try once more. A closed passkey prompt saves nothing and keeps its own message.
  const saved=await unfinished(kit);
  if(!saved)throw problem??notice(failed);
  return resume(kit,storage,saved,birth);
}
