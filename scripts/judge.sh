#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export NEXT_TELEMETRY_DISABLED=1
if [ ! -e apps/web/.env.local ] && [ -f deployments/testnet.json ] && grep -q '^NEXT_PUBLIC_DROP_VAULT=C' .env.example; then
  cp -n .env.example apps/web/.env.local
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
