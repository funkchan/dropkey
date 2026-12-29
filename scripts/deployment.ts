import {createHash} from "node:crypto";
import {readFileSync, mkdirSync, writeFileSync} from "node:fs";
import {strict as assert} from "node:assert";
import {read,network,server,confirmed,expert} from "../integrations/chain.ts";

const [log,vault,creator,wasmHash]=process.argv.slice(2);
const tokens=Object.fromEntries(["XLM","USDC","EURC"].filter(k=>process.env[k]).map(k=>[k,process.env[k]!]));
assert.deepEqual(await read(vault,"assets"),Object.values(tokens));
assert.equal(createHash("sha256").update(await server.getContractWasmByContractId(vault)).digest("hex"),wasmHash);
const hashes=new Set(readFileSync(log,"utf8").match(/[0-9a-f]{64}/gi)??[]);
const history=await fetch("https://horizon-testnet.stellar.org/accounts/"+creator+"/transactions?order=desc&limit=6").catch(()=>null);
if(history?.ok)for(const record of (await history.json())._embedded.records)hashes.add(record.hash);
let receipt;
for(const h of hashes){
  const tx=await server.getTransaction(h);
  if(tx.status!=="SUCCESS")continue;
  const result=await confirmed(h);
  if(result.value===vault){receipt=result;break;}
}
assert(receipt,"No successful deployment transaction returning this contract ID");
const meta={network,cli:"30.0.1",vault,creator,wasmHash,tokens,ledger:receipt.ledger,hash:receipt.hash};
mkdirSync("deployments",{recursive:true});
writeFileSync("deployments/testnet.json",JSON.stringify(meta,null,2)+"\n");
// Published stellar/smart-account-kit deployment manifests (see README).
// An old manifest is insufficient evidence after a testnet reset.
const accountHash="c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
const verifier="CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
const verifierHash="e63a030d0f1a1481e36059a4837c433083b33e704c1f9625b7314795b6d72b76";
const vars:Record<string,string>={DROP_VAULT:vault,...tokens};
try {
  const accountBytes=await server.getContractWasmByHash(accountHash,"hex");
  const verifierBytes=await server.getContractWasmByContractId(verifier);
  assert.equal(createHash("sha256").update(accountBytes).digest("hex"),accountHash);
  assert.equal(createHash("sha256").update(verifierBytes).digest("hex"),verifierHash);
  vars.ACCOUNT_WASM=accountHash;
  vars.WEBAUTHN_VERIFIER=verifier;
} catch {
  console.warn("Wallet binaries could not be verified. Passkeys disabled. Check the current upstream manifests.");
}
const lines=["DROP_VAULT","XLM","USDC","EURC","ACCOUNT_WASM","WEBAUTHN_VERIFIER"].map(k=>"NEXT_PUBLIC_"+k+"="+(vars[k]||""));
writeFileSync(".env.example",lines.join("\n")+"\n# Leave blank on localhost. Every other host needs its public origin here.\nNEXT_PUBLIC_APP_URL=\nCHANNELS_API_KEY=\n");
console.log(vault,expert(receipt.hash));
