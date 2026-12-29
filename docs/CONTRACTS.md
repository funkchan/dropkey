# Dropkey vault

[Vault implementation](../contracts/drop_vault/src/lib.rs) and [SAC lifecycle tests](../contracts/drop_vault/tests/lifecycle.rs). The vault is [deployed on testnet](../deployments/testnet.json) and its lifecycle has been [run there](../deployments/smoke.json).

## Lifecycle

- Constructor takes one to three trusted seven-decimal SAC addresses. The deployment script derives them from asset identifiers. Never deploy with arbitrary token contracts. No admin withdrawal or upgrade entrypoint.
- The instance stores Assets, NextId and the mutation lock. Persistent Record(id), Claimed(id, address), Count(creator) and Owned(creator, index) back get, has_claimed, count and owned. Archived data must be restored before use. Automatic TTL maintenance is not included.
- create requires creator authorization over all terms and the nested SAC transfer. Per-slot amount and count must be positive. Funding is checked i128 multiplication. The vault checks the received balance delta. Metadata is SHA-256 of UTF-8 note bytes. The occasion field is 0 for cash, 1 for payouts, 2 for giveaways and 3 for rewards.
- A shared link permits any holder to claim once per address. It is not a one-person guarantee.
- A payout list reserves each payment. The browser creates one drop per distinct amount with one slot per recipient, signs each recipient's claim with the link key, then discards the key. The link carries that signature instead of the key, so the vault accepts it only from that address. Recipient addresses are not stored in the drop.
- claim requires claimant authorization, all configured proofs, unexpired Open state and an unused address. Only the authenticated claimant receives the amount. The final slot marks Filled.
- Phase 2 accepts whole-second Unix expiries encoded in milliseconds. The vault converts ledger seconds to milliseconds with checked multiplication. At equality, claim stops and only the creator can claw back residual funds. No early cancellation. Return marks Returned and clears remaining slots and units.
- Mutations run under an instance lock, update settlement state before payout, and fail atomically on transfer or authorization errors. Blend terms, PQ keys and unsolicited clawback proofs fail closed.

| Event topics | Data fields |
| --- | --- |
| DropCreated, id, creator | asset, per_slot, slots, expires_ms, metadata_hash |
| DropClaimed, id, claimant | asset, paid, remaining |
| DropClawedBack, id, creator | asset, paid |

## Claim gates

An absent link key and absent code hash explicitly mean public first-come access. Private links require an ephemeral Ed25519 key. Store its public key on-chain and carry the random seed only in the URL fragment. Sign Soroban XDR of the tuple (Symbol("dropkey_link_v1"), network_id, vault, id, claimant). Verify against the stored key. A copied signature cannot redirect a payment.

For code-gated claims, use a high-entropy random 32-byte code delivered separately. The client uses it as an Ed25519 seed. Store SHA-256 of the raw public key as code_hash. The secret_preimage argument carries that public key and a signature over the same tuple with Symbol("dropkey_code_v1"). Verify both hash and signature. This keeps the reusable secret out of transaction history for multi-winner drops. Short human passwords permit offline guessing and are excluded. Require both proofs when both gates are configured. Reject unexpected proofs.

The browser creates private links. The separate optional code proof is currently contract-only. The fragment is a bearer secret. Never share it with a link preview service or include it in logs. Observing a signed transaction does not reveal the seed.

## Roadmap · Post-quantum clawback authorization

The vault reconstructs Clawback from network ID, current contract, stored state, id and the proof deadline. Require ledger time ≤ valid_until_ms. Sign the Soroban SCVal XDR of that struct with ML-DSA-65 and ASCII context dropkey.clawback.v1. The verifier must invoke Protocol 30 verify_sig_ml_dsa_65 through the pinned SDK and abort on failure. Reject a missing proof for a stored key or an unsolicited proof without one. Terminal status prevents reuse. A changed remaining count invalidates stale signatures. Never accept a caller-selected verifier or replacement key.

## Roadmap · Blend settlement

Without Blend, units equal stroops. With Blend, require supports(asset), supply the exact principal and credit only measured newly minted units to this id. Reject fewer units than slots. Redeem floor(units / remaining) per claim, all residual units on close. Verify exact units burned and actual positive vault balance delta against adapter output. Reject partial or illiquid redemptions atomically. If the pool cannot support exact unit accounting, leave that reserve disabled. Quote is indicative only. Yield follows the redeemed shares to the recipient or returning creator. Disclose loss and liquidity risk before funding. Never subsidize a shortfall from another drop.

## Required integration tests before enabling funds

Exercise real SAC transfers, auth trees, expiry equality, duplicate claims, wrong claimant and network, invalid gates, simultaneous final claims, archived markers, rollback and event reconciliation. Test published ML-DSA-65 vectors, malformed inputs, altered action fields, missing proofs, replay and early cancel. On a verified Blend testnet reserve reconcile two overlapping drops, rounding, yield, unavailable liquidity and final dust against pool positions and wallet deltas.
