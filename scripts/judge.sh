#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export NEXT_TELEMETRY_DISABLED=1
npm ci --no-audit --no-fund
npm test
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
rustc --edition=2021 --test contracts/drop_vault/src/math.rs -o "$tmp/math"
"$tmp/math"
npm run build
npm start -w apps/web -- --hostname 127.0.0.1
