# Dropkey · Stellar Testnet

Fund equal-value slots with a Stellar wallet, share a private link or QR, then claim into a WebAuthn smart account. [XLM vault on Stellar Testnet](https://stellar.expert/explorer/testnet/contract/CBN2LXC7ACSKH5RNR6J66RBGCKFBP5ETG24QOYLJVZUFSAIQMOVWDRAV) · [Deployment receipt](https://stellar.expert/explorer/testnet/tx/095692f0e8ff1d119d5bcb8513561441e4611fe2ac8ca96ed8f9a12544861954) · [Verified metadata](deployments/testnet.json)

The vault was deployed at ledger 6,380,493 with Stellar CLI 30.0.1 for compilation and local transaction signing and the Stellar SDK for RPC submission. This deployment accepts XLM only. The browser passkey and gas sponsorship flow still requires verification with a Channels key.

## Verified XLM smoke · drop 1

[create](https://stellar.expert/explorer/testnet/tx/f7489796792c86b89d12eb3b3adea87fd758b3fc63ec8ac8b5d07c247b1efa82) → [claim](https://stellar.expert/explorer/testnet/tx/8dd365dea7eb74612c5748c6f937924b8c83aa8cf8b3466abe04abe206312a05) → [clawback](https://stellar.expert/explorer/testnet/tx/1f1608edb9e1ae7f13841fe331ebd198ac53b06195c19090d85797ebece84138) · [RPC results](deployments/smoke.json)

Two slots of 1 XLM each. The first claim passed the fee-adjusted balance check. After expiry the creator recovered 1 XLM and the vault returned to its initial balance. Final state was Returned with zero remaining slots. Both signers were temporary classic testnet accounts.

## Run locally

Use Node ≥22.12, npm, stable Rust and a POSIX shell. From the repo root run:

```sh
npm run judge
```

Open [Dropkey](http://localhost:3000). On first run the script copies public settings from .env.example into apps/web/.env.local if absent. Without a configured deployment this tests the planner, relay policy and Rust arithmetic, builds the four screens and starts the local server. Funding is disabled. With a vault in apps/web/.env.local the same command also runs the Soroban suite and builds the Stellar integration. Keep one secure origin for WebAuthn.

To run the live XLM smoke against the existing deployment without redeploying, use `npm run stellar && npm run smoke`. The script requires Friendbot and testnet RPC access.

## Fresh testnet deployment on macOS

Use a dedicated testnet wallet. Never paste a funded wallet seed into the app or a shell command. Run these from the project root with network access:

```sh
rustup target add wasm32v1-none
cargo install --locked stellar-cli --version 30.0.1
stellar --version
npm ci
npm run stellar
bash scripts/deploy-testnet.sh
npm run smoke
```

- The integration package has its own dependency tree. Its build runs strict TypeScript checks on the browser adapter, server adapter and both TypeScript scripts before producing the browser and server modules. The integration dependencies and Rust workspace have separate lockfiles.
- If CLI RPC access fails, use `DROPKEY_TRANSPORT=sdk bash scripts/deploy-testnet.sh` for the XLM-only deployment path. It signs locally with the CLI and sends through the SDK. Check for an existing deployment before retrying.
- The deployment command runs workspace tests, builds the vault, creates or reuses the CLI account named dropkey-testnet, funds via Friendbot as needed, and sets up XLM. To include stablecoins, export USDC_ISSUER and/or EURC_ISSUER with independently verified testnet issuer G-addresses **before** deployment. Check wallet trustlines and fund those assets separately. The immutable allowlist contains only selected SACs.
- After matching the deployed WASM hash, the vault's asset list and a successful transaction returning the contract address, the script writes deployments/testnet.json and replaces the public .env.example. Verify the printed Stellar Expert URL. A redeployment makes a new vault. Preserve previous IDs and links separately.
- The script checks the [account WASM](https://github.com/stellar/smart-account-kit/blob/main/docs/deployments-stellar-accounts-0.8-2026-10-25.md) and [WebAuthn verifier](https://github.com/stellar/smart-account-kit/blob/main/docs/deployments-protocol-27-2026-07-09.md) against the upstream manifests. Empty wallet fields mean verification failed. Recheck the pinned binaries and testnet reset status before enabling passkeys.
- Smoke uses two fresh in-memory Friendbot accounts. It creates a two-slot XLM drop, verifies escrow, signs a recipient-bound claim, checks the fee-adjusted recipient balance, waits for expiry, then checks the residual refund and final state. Allow about two minutes. Avoid concurrent funding or claims on this vault during the balance assertions. The script prints confirmed transaction links. This does not exercise browser passkeys or Channels.

## Browser verification

Copy .env.example to apps/web/.env.local on first use. For existing files merge the public values manually. Put the [Channels testnet API key](https://docs.openzeppelin.com/relayer/guides/stellar-channels-guide) only in the server variable CHANNELS_API_KEY in that local file. Never put it under NEXT_PUBLIC_. Rebuild after public configuration changes.

```sh
cp -n .env.example apps/web/.env.local
open -e apps/web/.env.local
# Save the local configuration before continuing
npm run judge
```

1. On / choose XLM, fund a small drop and approve the testnet transaction in the wallet. Save the private link before navigating away. Dropkey cannot recover the fragment.
2. Open the complete link on the same origin in a WebAuthn-capable browser. A new wallet needs passkey registration and authorization. A returning wallet may restore its local session. Confirm the receipt on Stellar Expert and check /vault. Fresh-device discovery without an indexer is not configured.
3. Send a small amount to a funded Stellar account or re-drop it. The vault shows recent claim events, subject to RPC retention. Creator wallet drops appear on /dashboard. Use the original signing wallet and refresh after expiry to return residual funds. For re-dropped funds, choose the passkey account on the dashboard.
4. Review [the contract and trust model](docs/CONTRACTS.md). The relay has a local per-process limit for testing. Use shared quotas and abuse controls before public exposure. This is not an audited mainnet release.

## Code map and checks

| Path | Responsibility |
| --- | --- |
| contracts/drop_vault | Vault, SAC transfers, authorization, creator index, events and lifecycle tests |
| contracts/pq_admin and contracts/blend_adapter | Phase 3 interfaces only |
| integrations | Stellar SDK 17 XDR, Stellar Wallets Kit, smart-account-kit, QR and Channels |
| apps/web/app | Next.js App Router UI and server-only /api/channels |
| scripts | Judge entry point and testnet deployment and smoke checks |

Run `cargo test --workspace`, `npm test`, `npm run typecheck` and `npm run build` separately after installing both dependency trees. The web project alone can be checked with `npm run typecheck -w apps/web`. Serve from the monorepo with the generated integrations/sponsor.mjs and its dependencies present. Do not deploy only the Next.js build output.
