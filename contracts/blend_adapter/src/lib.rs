#![no_std]
use soroban_sdk::{contractclient, Address, Env};

/// Handavi interface, distinct from Blend's upstream pool ABI.
/// Constructor fixes the trusted vault and pool. Both mutations require vault auth.
#[contractclient(name = "AdapterClient")]
pub trait Adapter {
    fn supports(env: Env, asset: Address) -> bool;
    /// Pull principal from vault and return actual position units minted.
    fn supply(env: Env, drop_id: u64, asset: Address, principal: i128) -> i128;
    /// Burn exact position units and return measured proceeds delivered to vault.
    fn redeem(env: Env, drop_id: u64, units: i128) -> i128;
    fn quote(env: Env, drop_id: u64, units: i128) -> i128;
}
