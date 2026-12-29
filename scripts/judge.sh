#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export NEXT_TELEMETRY_DISABLED=1
if [ ! -e apps/web/.env.local ] && [ -f deployments/testnet.json ] && grep -q '^NEXT_PUBLIC_DROP_VAULT=C' .env.example; then
  cp -n .env.example apps/web/.env.local
fi
vault=$(sed -n 's/.*"vault": "\(C[A-Z2-7]*\)".*/\1/p' deployments/testnet.json 2>/dev/null || true)
if [ -n "$vault" ] && [ -z "${NEXT_PUBLIC_DROP_VAULT:-}" ] && ! grep -q "^NEXT_PUBLIC_DROP_VAULT=$vault" apps/web/.env.local; then
  echo "Warning: apps/web/.env.local does not use the deployed vault $vault. Copy the NEXT_PUBLIC values from .env.example." >&2
fi
npm ci --no-audit --no-fund
npm test
npm run typecheck -w apps/web
if [ -n "${NEXT_PUBLIC_DROP_VAULT:-}" ] || grep -q '^NEXT_PUBLIC_DROP_VAULT=C' apps/web/.env.local 2>/dev/null; then
  cargo test --workspace
  npm run stellar
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
rustc --edition=2021 --test contracts/drop_vault/src/math.rs -o "$tmp/math"
"$tmp/math"
npm run build
npm start -w apps/web -- --hostname localhost
