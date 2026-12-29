import {test} from "node:test";
import assert from "node:assert/strict";
import {MemoryStorage} from "smart-account-kit";
import {openAccount,type Birth} from "./account.ts";

const contractId="C-account";
// Behaves like smart-account-kit: it saves the passkey first and only then deploys the account.
function device(outcomes:("ok"|"fail"|"lost")[]){
  const storage=new MemoryStorage();
  const state={passkeys:0,birth:undefined as Birth|undefined};
  const submit=async(credentialId:string)=>{
    const outcome=outcomes.shift();
    if(state.birth)throw Error("account already exists");
    if(outcome!=="fail")state.birth={hash:"a".repeat(64),ledger:7};
    await storage.update(credentialId,{deploymentStatus:outcome==="ok"?"deployed":"failed"});
    return {contractId,submitResult:{success:outcome==="ok",hash:""}};
  };
  const kit={
    async createWallet(){
      const credentialId="passkey-"+ ++state.passkeys;
      await storage.save({credentialId,contractId,publicKey:new Uint8Array(65),createdAt:state.passkeys,isPrimary:true,deploymentStatus:"pending"});
      return submit(credentialId);
    },
    async connectWallet({credentialId}:{credentialId:string}){
      assert.equal((await storage.get(credentialId))?.deploymentStatus,"deployed");
      return {credentialId,contractId};
    },
    credentials:{
      getPending:async()=>(await storage.getAll()).filter(c=>c.deploymentStatus!=="deployed"),
      deploy:submit,
      async sync(credentialId:string){
        if(state.birth)await storage.update(credentialId,{deploymentStatus:"occupied"});
        return false;
      }
    }
  };
  const open=()=>openAccount(kit as unknown as Parameters<typeof openAccount>[0],storage,async()=>state.birth);
  return {open,state,storage};
}

test("a failed setup is finished with the same passkey",async()=>{
  const {open,state}=device(["fail","fail","ok"]);
  await assert.rejects(open(),/will be reused/);
  assert.equal(await open(),contractId);
  assert.equal(state.passkeys,1);
});
test("one slow or failed reply is retried without asking the person",async()=>{
  const {open,state}=device(["fail","ok"]);
  assert.equal(await open(),contractId);
  assert.equal(state.passkeys,1);
});
test("an account that was created despite a lost reply is found",async()=>{
  const {open,state,storage}=device(["lost"]);
  assert.equal(await open(),contractId);
  assert.equal(state.passkeys,1);
  assert.equal((await storage.get("passkey-1"))?.creationLedger,7);
});
test("a first setup registers one passkey",async()=>{
  const {open,state}=device(["ok"]);
  assert.equal(await open(),contractId);
  assert.equal(state.passkeys,1);
});
