#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
stellar --version | grep -Eq '(^| )30\.0\.1($| )' || { echo 'Install Stellar CLI 30.0.1' >&2; exit 1; }
cargo test --workspace
stellar contract build --package drop_vault
wasm=target/wasm32v1-none/release/drop_vault.wasm
test -s "$wasm"
test -d integrations/node_modules || { echo 'Run npm run stellar first' >&2; exit 1; }
alias_name=dropkey-testnet
if ! stellar keys address "$alias_name" >/dev/null 2>&1; then
  stellar keys generate "$alias_name" --network testnet
fi
creator=$(stellar keys address "$alias_name")
if ! curl -fsS "https://horizon-testnet.stellar.org/accounts/$creator" >/dev/null; then
  curl -fsS "https://friendbot.stellar.org/?addr=$creator" >/dev/null
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
if [[ ${DROPKEY_TRANSPORT:-cli} == sdk ]]; then
  if [[ -n ${USDC_ISSUER:-} || -n ${EURC_ISSUER:-} ]]; then
    echo "SDK transport supports only native XLM" >&2
    exit 1
  fi
  unset USDC EURC
  export XLM
  XLM=$(stellar contract id asset --network testnet --asset native)
  node --experimental-strip-types integrations/deploy.ts "$wasm" "$creator" "$alias_name" | tee "$tmp/deploy"
  id=$(tail -1 "$tmp/deploy")
  local_hash=$(stellar contract info hash --wasm "$wasm")
  exec node --experimental-strip-types scripts/deployment.ts "$tmp/deploy" "$id" "$creator" "$local_hash"
fi
setup_sac(){
  local asset=$1 id
  id=$(stellar contract id asset --network testnet --asset "$asset")
  if ! stellar contract invoke --network testnet --source "$alias_name" --id "$id" --send=no -- decimals >/dev/null 2>&1; then
    stellar contract asset deploy --network testnet --source "$alias_name" --asset "$asset" >&2
  fi
  test "$(stellar contract invoke --network testnet --source "$alias_name" --id "$id" --send=no -- decimals)" = 7
  printf '%s' "$id"
}
export XLM USDC EURC
XLM=$(setup_sac native)
USDC= EURC=
if [[ -n ${USDC_ISSUER:-} ]]; then USDC=$(setup_sac "USDC:$USDC_ISSUER"); fi
if [[ -n ${EURC_ISSUER:-} ]]; then EURC=$(setup_sac "EURC:$EURC_ISSUER"); fi
assets=$(node -p 'JSON.stringify([process.env.XLM,process.env.USDC,process.env.EURC].filter(Boolean))')
stellar contract deploy --network testnet --source "$alias_name" --wasm "$wasm" -- --assets "$assets" 2>&1 | tee "$tmp/deploy"
id=$(grep -E '^C[A-Z2-7]{55}$' "$tmp/deploy" | tail -1)
test -n "$id"
local_hash=$(stellar contract info hash --wasm "$wasm")
test "$local_hash" = "$(stellar contract info hash --network testnet --id "$id")"
node --experimental-strip-types scripts/deployment.ts "$tmp/deploy" "$id" "$creator" "$local_hash"
