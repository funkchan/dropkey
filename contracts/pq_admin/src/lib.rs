#![no_std]
use soroban_sdk::{contractclient, contracttype, Address, BytesN, Env};

pub type PublicKey = BytesN<1952>;
pub type Signature = BytesN<3309>;

#[contracttype]
#[derive(Clone)]
pub struct Clawback {
    pub network: BytesN<32>,
    pub vault: Address,
    pub drop_id: u64,
    pub creator: Address,
    pub asset: Address,
    pub remaining: u32,
    pub expires_ms: u64,
    pub valid_until_ms: u64,
}

/// Stateless verifier. A failed host verification aborts the invocation.
#[contractclient(name = "VerifierClient")]
pub trait Verifier {
    fn verify(env: Env, key: PublicKey, action: Clawback, signature: Signature);
}
