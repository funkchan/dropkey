# Dropkey · Stellar Testnet

Fund equal-value slots with a Stellar wallet, share a private link or QR, then claim into a WebAuthn smart account. [Vault on Stellar Testnet](https://stellar.expert/explorer/testnet/contract/CB6PJ34IN72YDGLVFJQ2ZRUCYSDTJKNLC7B7ZAN54KUVYFMYPZGH2RIS) · [Deployment receipt](https://stellar.expert/explorer/testnet/tx/0205e3c7747585e5f6577604ffc77f72f76770ca5ffb06e147878a245c6f559a) · [Verified metadata](deployments/testnet.json)

The vault accepts XLM, Circle USDC and Circle EURC. It was deployed at ledger 6,380,611 with Stellar CLI 30.0.1.

## Verified in the browser · 29 December 2026

Chromium with a virtual WebAuthn authenticator ran create → link and QR → passkey claim → receipt → send → re-drop against this vault. OpenZeppelin Channels paid the network fee and the recipient received the full amount.

| Asset | Create | Passkey claim |
| --- | --- | --- |
| 2.5 USDC | [drop 21](https://stellar.expert/explorer/testnet/tx/00279861b1e8b98ea3d11729c6d929458d2eab81d1f1ae6914b8f453ec08ee53) | [claim](https://stellar.expert/explorer/testnet/tx/e70481073991c51a8bbf6175a733359dc8117292329f1a33f02e0d6f41eb5a41) |
| 2.5 XLM | [drop 13](https://stellar.expert/explorer/testnet/tx/e066af8ff30e45b544995a266fb9d01a28e87d61c00e56f1c076494d0b637ce8) | [claim](https://stellar.expert/explorer/testnet/tx/39e845f42c92e7780a39af71a66a3f8c82c3ed232d2e4689077b39cd7c510d97) |

The funding wallet was a scripted stand-in for a browser extension that signed with a temporary testnet key. [Screens and states](docs/screenshots) come from the same runs. See [e2e](e2e) to repeat them.

## Verified contract smoke · drop 2

[create](https://stellar.expert/explorer/testnet/tx/f4075a299f50b23ca59138a74517704c5ed2d5e771dbb46002b70d009e084946) → [claim](https://stellar.expert/explorer/testnet/tx/73117f5dfe98fafeb6b51357109ddf882b7cf10d521a5524626fe3bed154341a) → [clawback](https://stellar.expert/explorer/testnet/tx/4ada34768993d5a6df614a8b5af952810e23e82a8be09524ac3beb16ab9d249c) · [RPC results](deployments/smoke.json)

Two slots of 1 XLM each. The first claim passed the fee-adjusted balance check. After expiry the creator recovered 1 XLM and the vault returned to its initial balance. Final state was Returned with zero remaining slots. Both signers were temporary classic testnet accounts.

## Run locally

Use Node ≥22.12, npm, stable Rust and a POSIX shell. From the repo root run:

```sh
npm run judge
```

Open [Dropkey](http://localhost:3000). On first run the script copies public settings from .env.example into apps/web/.env.local if absent. Without a configured deployment this tests the planner, relay policy and Rust arithmetic, builds the four screens and starts the local server. Funding is disabled. With a vault in apps/web/.env.local the same command also runs the Soroban suite and builds the Stellar integration. Set PORT to use another port. Keep one secure origin for WebAuthn.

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

Copy .env.example to apps/web/.env.local on first use. For existing files merge the public values manually. npm run judge warns when the vault differs from deployments/testnet.json. Put the [Channels testnet API key](https://docs.openzeppelin.com/relayer/guides/stellar-channels-guide) only in the server variable CHANNELS_API_KEY in that local file. Never put it under NEXT_PUBLIC_. Rebuild after public configuration changes.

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
| e2e | Playwright flow and state capture against testnet |
| scripts | Judge entry point and testnet deployment and smoke checks |

Run `cargo test --workspace`, `npm test`, `npm run typecheck` and `npm run build` separately after installing both dependency trees. The web project alone can be checked with `npm run typecheck -w apps/web`. Serve from the monorepo with the generated integrations/sponsor.mjs and its dependencies present. Do not deploy only the Next.js build output.
