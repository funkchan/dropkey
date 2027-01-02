# Handavi

**Send XLM, USDC or EURC on Stellar to one person or a whole list. They claim with a passkey and pay no gas.**

Handavi is for people sending gifts, small teams paying contributors, and communities running giveaways.

- **Recipient-bound, single-use claims.** Every claim is signed for one address and each address can claim once. Payout links are reserved when you fund them, so a forwarded link still pays only the person you named.
- **Escrow the sender controls.** Funds wait in a Soroban vault with no admin withdrawal and no upgrade path. After expiry only the sender can take back what was not claimed.
- **One person or a list.** Send a cash link, a first-come giveaway or a reward, or paste a CSV of addresses and amounts.
- **Free claims.** Recipients need no wallet app, seed phrase or XLM. A passkey creates their Stellar smart account, and the same passkey opens it on their other devices. OpenZeppelin Channels pays the network fee, also for people who claim with a normal wallet.
- **Links you can get again.** The sender's own signature recreates a link or a whole payout list from the dashboard. Handavi never stores a link.

Payments are real testnet transactions; nothing in the app is mocked.

| | |
| --- | --- |
| Live app | <https://handavi.funkchan.net> |
| Network | Stellar Testnet |
| Contract | [`CB6PJ34IN72YDGLVFJQ2ZRUCYSDTJKNLC7B7ZAN54KUVYFMYPZGH2RIS`](https://stellar.expert/explorer/testnet/contract/CB6PJ34IN72YDGLVFJQ2ZRUCYSDTJKNLC7B7ZAN54KUVYFMYPZGH2RIS) |
| Payout helper | [`CDLRIP2XHY4LUGCTXQTAF7HHLJSH6NIAXX3LC7HJQ5M232CQGQZYGH35`](https://stellar.expert/explorer/testnet/contract/CDLRIP2XHY4LUGCTXQTAF7HHLJSH6NIAXX3LC7HJQ5M232CQGQZYGH35) |
| Contract smoke | [create](https://stellar.expert/explorer/testnet/tx/f4075a299f50b23ca59138a74517704c5ed2d5e771dbb46002b70d009e084946) → [claim](https://stellar.expert/explorer/testnet/tx/73117f5dfe98fafeb6b51357109ddf882b7cf10d521a5524626fe3bed154341a) → [clawback](https://stellar.expert/explorer/testnet/tx/4ada34768993d5a6df614a8b5af952810e23e82a8be09524ac3beb16ab9d249c) |
| Gasless passkey claims | [USDC](https://stellar.expert/explorer/testnet/tx/e70481073991c51a8bbf6175a733359dc8117292329f1a33f02e0d6f41eb5a41) · [XLM](https://stellar.expert/explorer/testnet/tx/c2b87e40bbdd4ddb9d2ecd6c02042d5fc1a47cd7e4b6616da455693e07983729) |
| Payout list claims | [wallet recipient](https://stellar.expert/explorer/testnet/tx/86aa99d2109e8b3225fbdc95ffb1ff4f3662ced2e7f7450492b648a922f4b0c4) · [passkey recipient](https://stellar.expert/explorer/testnet/tx/77acd6c723d46e8c9531ee7f76bb2df7e793638fe1858a7bbf0bcb9541b66fc0) |

[Screens and states](docs/screenshots) · [Contract and trust model](docs/CONTRACTS.md) · [Browser tests](e2e)

## How to run

You need Node 22.18 or later, stable Rust and a POSIX shell.

```sh
git clone https://github.com/funkchan/dropkey && cd dropkey
npm run judge
```

That one command installs everything, runs the unit and contract tests, builds the app and serves it at <http://localhost:3000>. Set `PORT` to use another port. The first run copies the public testnet settings from `.env.example` to `apps/web/.env.local`.

Claims also need a free [Channels testnet API key](https://docs.openzeppelin.com/relayer/guides/stellar-channels-guide). Add it to `apps/web/.env.local` and run the command again. Without it you can still fund drops from a wallet.

| Variable | Purpose |
| --- | --- |
| `CHANNELS_API_KEY` | Server-only secret. Pays network fees for claims. |
| `NEXT_PUBLIC_APP_URL` | Public origin for share links, QR codes and passkeys. Blank on localhost, required everywhere else. |
| `NEXT_PUBLIC_DROP_VAULT` | Vault contract |
| `NEXT_PUBLIC_DROP_BATCH` | Creates up to 25 drops under one approval. Without it, payouts ask once per amount. |
| `NEXT_PUBLIC_XLM`, `NEXT_PUBLIC_USDC`, `NEXT_PUBLIC_EURC` | Asset contracts |
| `NEXT_PUBLIC_ACCOUNT_WASM`, `NEXT_PUBLIC_WEBAUTHN_VERIFIER` | Passkey account code and verifier |

To try it, fund a small XLM drop from a testnet wallet, open the link in another browser profile and claim with a passkey. `npm run stellar && npm run smoke` repeats the contract smoke with temporary accounts.

## Deploy to Cloudflare Workers

The app runs on Workers through [OpenNext](https://opennext.js.org/cloudflare). [`apps/web/wrangler.jsonc`](apps/web/wrangler.jsonc) attaches the custom domain and the Durable Objects behind the relays and the account lookup.

```sh
npm ci
npm run preview        # Workers runtime at http://localhost:8787
npx wrangler login
npx wrangler secret put CHANNELS_API_KEY --config apps/web/wrangler.jsonc
npm run deploy
```

`CHANNELS_API_KEY` is the only secret. The build takes public values from `.env.example`, ignores `.env.local` and stops if a local secret appears in the bundle. For another domain, change it in `wrangler.jsonc` and `scripts/worker.sh`. Passkeys are tied to the domain, so moving it means recipients start with new passkeys. Testnet passkeys made on dropkey.funkchan.net start fresh on handavi.funkchan.net. Old links on dropkey.funkchan.net redirect to the same path and hash on handavi.funkchan.net.

Two routes pay network fees, and both accept requests only from the app's own origin.

- `/api/channels` sponsors Handavi calls signed by verified passkey accounts. It allows 30 requests a minute per visitor and 60 in total.
- `/api/claims` sponsors claims from ordinary wallets. It accepts exactly one signed `claim` on the vault that pays its own signer, expires within a minute and costs at most 0.05 XLM. The claim must pass a simulation first. It allows 10 requests a minute per visitor, 60 in total and 5 per account, and spends at most 10 XLM a day. Failed submissions count, and the same transaction is never sent twice.

A synced passkey finds its account on a new device through `/api/lookup`. The server hands out a challenge that works once, for two minutes, and answers only a passkey that signed it for this site. It returns the transaction that created the account, which is public. It stores that transaction under the account's address, never overwrites it and never stores a credential ID. A credential ID on its own gets nothing, and the answer authorizes nothing: every payment is checked on-chain.

Durable Objects keep the limits, challenges, daily budget and account records, so they hold across Worker instances and locations. Logs name a fixed reason for each refusal and never quote the request.

A link's private key stays in the part of the URL after `#`, which browsers never send. Pages run only Handavi's own scripts, styles and fonts, connect only to Stellar testnet, the two relays and the lookup, and send no referrer. [`apps/web/lib/page-policy.ts`](apps/web/lib/page-policy.ts) holds that policy. HTML is also marked `no-transform`, so Cloudflare does not add its analytics script.

## What is unfinished

- This is a testnet project and has not been audited.
- A payout takes up to 100 recipients. One approval covers 25 different amounts, because Stellar limits the events in one transaction.
- Taking back an expired payout still needs one approval per different amount.
- Links can be shown again only if the wallet signs messages, or the passkey and browser support PRF. Albedo, Rabet and MetaMask do not sign messages here. The app then says to save the link.
- Payout recipients and notes are not on-chain. Another browser asks for the payout list again and leaves the note out.
- Cash links and giveaways are not reserved for a named person. Anyone holding the link can claim an open slot.
- There is no early cancellation. Senders take back unclaimed funds after expiry, and a link that got into the wrong hands cannot be revoked before then.
- A wallet must approve a sponsored claim within a minute. Slower signers, such as hardware wallets, can pay the fee of about 0.01 XLM themselves.
- A passkey opens its account on a new device only if the password manager synced the passkey there.
- Browser tests use a virtual passkey and a scripted wallet.
- The npm audit reports 14 low findings, all from `elliptic`, which has no fixed release. The wallet kit installs it for a wallet that Handavi does not offer, so it is not in the app.

## Code map

| Path | Responsibility |
| --- | --- |
| `contracts/drop_vault` | Escrow, claims, clawback, events and lifecycle tests |
| `integrations` | Stellar transactions, wallets, passkey accounts, links and the Channels sponsor |
| `contracts/drop_batch` | Creates several drops in one transaction. Holds no funds and has no admin. |
| `apps/web` | Next.js app, the relays, the account lookup and the Workers config |
| `e2e` | Playwright runs against testnet |
| `scripts` | Judge, Workers, contract deployment and smoke commands |

Run checks on their own with `cargo test --workspace`, `npm test`, `npm test --prefix integrations` and `npm run typecheck`.

## Deploy a new contract

Use a dedicated testnet wallet and never paste a funded seed into the app or a command.

```sh
rustup target add wasm32v1-none
cargo install --locked stellar-cli --version 30.0.1
npm ci && npm run stellar
bash scripts/deploy-testnet.sh
npm run smoke
```

The script tests and builds the vault, deploys it from a Friendbot-funded CLI account named `dropkey-testnet`, checks the deployed code hash, then writes `deployments/testnet.json` and `.env.example`. To include stablecoins, export `USDC_ISSUER` and `EURC_ISSUER` with verified testnet issuers first. The asset list cannot change after deployment. If CLI network access fails, set `DROPKEY_TRANSPORT=sdk` for an XLM-only deployment, and check for an existing deployment before retrying.
