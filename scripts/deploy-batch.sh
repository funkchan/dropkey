#!/usr/bin/env bash
# Deploys the payout batch contract next to the existing vault. Testnet only.
set -euo pipefail
cd "$(dirname "$0")/.."
stellar --version | grep -Eq '(^| )30\.0\.1($| )' || { echo 'Install Stellar CLI 30.0.1' >&2; exit 1; }
cargo test -p drop_batch
stellar contract build --package drop_batch
wasm=target/wasm32v1-none/release/drop_batch.wasm
id=$(stellar contract deploy --network testnet --source dropkey-testnet --wasm "$wasm" | tail -1)
hash=$(stellar contract info hash --wasm "$wasm")
test "$hash" = "$(stellar contract info hash --network testnet --id "$id")"
node -e '
const fs=require("fs"),[id,hash]=process.argv.slice(1),path="deployments/testnet.json";
fs.writeFileSync(path,JSON.stringify({...JSON.parse(fs.readFileSync(path,"utf8")),batch:id,batchWasmHash:hash},null,2)+"\n");
const env=fs.readFileSync(".env.example","utf8").replace(/^NEXT_PUBLIC_DROP_BATCH=.*\n/m,"");
fs.writeFileSync(".env.example",env.replace(/^(NEXT_PUBLIC_DROP_VAULT=.*\n)/m,"$1NEXT_PUBLIC_DROP_BATCH="+id+"\n"));
' "$id" "$hash"
echo "$id"
