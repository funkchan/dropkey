# Proposed Soroban v1 contract

Rust client traits and contract types in [drop_vault](../contracts/drop_vault/src/lib.rs), [pq_admin](../contracts/pq_admin/src/lib.rs) and [blend_adapter](../contracts/blend_adapter/src/lib.rs) define the wire types. These are design commitments pending SDK compilation and host tests.

## Lifecycle

- Vault constructor `__constructor(verifier: Address, adapter: Option<Address>)` fixes immutable dependencies. Adapter constructor `__constructor(vault: Address, pool: Address)` binds one pool and one caller. Predict the vault address before adapter deployment. No upgrade or administrative withdrawal entrypoint in v1.
- Instance storage holds NextId (starts at 1, checked increment, never reused), Verifier and Adapter. Persistent Record(id) holds Drop. Persistent Claimed(id, address) holds true. Extend instance, code and claim markers through expiry plus recovery time. Restore archived entries before settlement. Never interpret an archived marker as permission to reclaim.
- create requires creator authorization over all terms and nested transfer. Check positive amount, nonzero slots, checked i128 product, future ledger expiry in Unix milliseconds, supported precision and actual received balance delta. Accept seven-decimal SAC assets, identify by address, never symbol. Metadata hash is SHA-256 of exact UTF-8 metadata bytes. Keep personal details off-chain. A single slot is a single transfer. Shared drops have equal slots. CSV rows with private recipients or unequal amounts become separate independently funded drops.
- claim requires claimant authorization. Check Open, ledger time strictly before expiry, unused claimant and all configured gates. A claimant address can claim once per drop. This cannot guarantee one person per claim. Mark claimed and decrement remaining and units before external settlement. Last claim sets Filled. Transfer actual proceeds only to claimant. Return paid stroops.
- clawback requires creator authorization for early cancellation and post-expiry recovery alike. Require Open and remaining > 0. Enforce the PQ policy below on both paths. Set Returned, clear remaining and units, settle all residual units to the stored creator and return actual stroops. No automatic refund at expiry.
- Abort the whole transaction on any failed check or subcall. Guard mutations during external calls. get returns None for missing IDs. has_claimed reads the persistent marker. Index events by contract, ledger, transaction and event index.

| Event topics | Data tuple |
| --- | --- |
| created, id, creator | asset, per_slot, slots, expires_ms, metadata_hash, blend, pq_enabled |
| claimed, id, claimant | asset, paid, units_burned, remaining |
| returned, id, creator | asset, paid, units_burned, early |

## Claim gates

An absent link key and absent code hash explicitly mean public first-come access. Private links require an ephemeral Ed25519 key. Store its public key on-chain and carry the random seed only in the URL fragment. Sign Soroban XDR of the tuple (Symbol("dropkey_link_v1"), network_id, vault, id, claimant). Verify against the stored key. A copied signature cannot redirect a payment.

For code-gated claims, use a high-entropy random 32-byte code delivered separately. The client uses it as an Ed25519 seed. Store SHA-256 of the raw public key as code_hash. The secret_preimage argument carries that public key and a signature over the same tuple with Symbol("dropkey_code_v1"). Verify both hash and signature. This keeps the reusable secret out of transaction history for multi-winner drops. Short human passwords permit offline guessing and are excluded. Require both proofs when both gates are configured. Reject unexpected proofs.

## Clawback authorization

The vault reconstructs Clawback from network ID, current contract, stored state, id and the proof deadline. Require ledger time ≤ valid_until_ms. Sign the Soroban SCVal XDR of that struct with ML-DSA-65 and ASCII context dropkey.clawback.v1. The verifier must invoke Protocol 30 verify_sig_ml_dsa_65 through the pinned SDK and abort on failure. Reject a missing proof for a stored key or an unsolicited proof without one. Terminal status prevents reuse. A changed remaining count invalidates stale signatures. Never accept a caller-selected verifier or replacement key.

## Settlement

Without Blend, units equal stroops. With Blend, require supports(asset), supply the exact principal and credit only measured newly minted units to this id. Reject fewer units than slots. Redeem floor(units / remaining) per claim, all residual units on close. Verify exact units burned and actual positive vault balance delta against adapter output. Reject partial or illiquid redemptions atomically. If the pool cannot support exact unit accounting, leave that reserve disabled. Quote is indicative only. Yield follows the redeemed shares to the recipient or returning creator. Disclose loss and liquidity risk before funding. Never subsidize a shortfall from another drop.

## Required integration tests before enabling funds

Exercise real SAC transfers, auth trees, expiry equality, duplicate claims, wrong claimant and network, invalid gates, simultaneous final claims, archived markers, rollback and event reconciliation. Test published ML-DSA-65 vectors, malformed inputs, altered action fields, missing proofs, replay and early cancel. On a verified Blend testnet reserve reconcile two overlapping drops, rounding, yield, unavailable liquidity and final dust against pool positions and wallet deltas.
