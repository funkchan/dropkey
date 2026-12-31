#![no_std]
use soroban_sdk::{contract, contractimpl, vec, Address, Env, IntoVal, Symbol, Val, Vec};

/// Funds several drops under one approval. It holds no funds, keeps no state and has no admin.
#[contract]
pub struct Batch;

#[contractimpl]
impl Batch {
    /// The creator authorizes the whole list, each vault call in it and each transfer under that.
    /// The vault checks the terms. If one drop fails, none are created.
    pub fn create(env: Env, creator: Address, vault: Address, drops: Vec<Val>) -> Vec<u64> {
        creator.require_auth();
        let mut ids = vec![&env];
        for terms in drops.iter() {
            let args = vec![&env, creator.into_val(&env), terms];
            ids.push_back(env.invoke_contract(&vault, &Symbol::new(&env, "create"), args));
        }
        ids
    }
}
