# Dropkey

Plan a Stellar payment by link. **Foundation milestone** for Stellar Hacks Full Orbit.

## How to run

From the repository root with Node ≥22.12, npm, stable Rust (rustc) and a POSIX shell:

```sh
npm run judge
```

Open [localhost:3000](http://127.0.0.1:3000). The script installs locked npm packages, runs TypeScript money tests and native Rust settlement arithmetic tests, builds Next.js and starts the production server. First install needs registry access or a populated npm cache. Use Ctrl+C to stop. No credentials required.

Try Giveaway with 3 recipients at 0.0000001 XLM each. Check that the total is 0.0000003 XLM. Change the two switches independently and inspect the recipient preview. Changing occasion resets the draft.

**Evidence boundary:** only the local planner at `/` runs. No custody, signing, deployed contracts, live yield, claim links, balances or transactions. The toggles express intent. No testnet IDs or hashes have been issued by this project. The judge command does not compile Soroban or run integration tests.

## Repository map

| Path | Responsibility |
| --- | --- |
| apps/web/app | Next.js App Router, Tailwind, occasion defaults and preview |
| apps/web/money.ts | Seven-decimal BigInt conversion, u32 slots and checked i128 total |
| contracts/drop_vault/src | Proposed vault ABI, storage keys and tested funding/share math |
| contracts/pq_admin/src | Stateless ML-DSA-65 verifier interface and signed action |
| contracts/blend_adapter/src | Vault-facing supply, redemption and quote interface |
| scripts/judge.sh | Reproducible local checks and launch |
| docs/CONTRACTS.md | Authorization, settlement, events and integration acceptance criteria |
| docs/UX_SPEC.md | Target experience, including screens still to build |

## Independent checks

- `npm ci && npm test && npm run build` checks the web workspace.
- `cargo fmt --all -- --check` checks Rust formatting.
- `cargo check --workspace && cargo test --workspace` requires crates.io access for Soroban SDK 30.0.0. The crates define client interfaces, not deployable WASM. Commit Cargo.lock after the first successful resolution.

## Road to testnet

1. Implement and test the vault and verifier against Protocol 30. Add the adapter only after checking the pool's actual ABI, reserve addresses and liquidity. See [contract design](docs/CONTRACTS.md).
2. Integrate Stellar SDK ^17.4.0 and Stellar Wallets Kit at funding. Add smart-account-kit WebAuthn claims at `/claim/[id]`, account activity at `/vault` and indexed creator events at `/dashboard`. Keep CHANNELS_API_KEY server-only. Restrict sponsorship to decoded, authorized operations on the pinned testnet contracts. Never relay arbitrary envelopes.
3. With Stellar CLI 30.0.1, record the network, ledger protocol, git revision, WASM hashes, deployed IDs and successful deploy, fund, claim and clawback transaction hashes. Verify each against testnet RPC and link each Stellar Expert receipt. Recheck after testnet resets. Never publish signing keys, claim fragments or codes.
