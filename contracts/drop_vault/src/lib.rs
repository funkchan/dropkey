#![no_std]
pub mod math;
use pq_admin::{PublicKey, Signature};
use soroban_sdk::{contractclient, contracterror, contracttype, Address, BytesN, Env};

#[contracttype]
#[derive(Clone)]
pub struct Terms {
    pub asset: Address,
    pub per_slot: i128,
    pub slots: u32,
    pub expires_ms: u64,
    pub metadata_hash: BytesN<32>,
    pub link_key: Option<BytesN<32>>,
    pub code_hash: Option<BytesN<32>>,
    pub blend: bool,
    pub pq_key: Option<PublicKey>,
}

#[contracttype]
#[derive(Clone)]
pub enum Status {
    Open,
    Filled,
    Returned,
}

#[contracttype]
#[derive(Clone)]
pub struct Drop {
    pub creator: Address,
    pub terms: Terms,
    pub remaining: u32,
    pub units: i128,
    pub status: Status,
}

#[contracttype]
#[derive(Clone)]
pub enum Key {
    NextId,
    Adapter,
    Verifier,
    Record(u64),
    Claimed(u64, Address),
}

#[contracttype]
#[derive(Clone)]
pub struct CodeProof {
    pub public_key: BytesN<32>,
    pub signature: BytesN<64>,
}

#[contracttype]
#[derive(Clone)]
pub struct Proof {
    pub valid_until_ms: u64,
    pub signature: Signature,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidTerms = 1,
    Missing = 2,
    Closed = 3,
    Expired = 4,
    AlreadyClaimed = 5,
    InvalidGate = 6,
    UnsupportedAsset = 7,
    SettlementFailed = 8,
    InvalidProof = 9,
    Overflow = 11,
}

#[contractclient(name = "VaultClient")]
pub trait Vault {
    fn create(env: Env, creator: Address, terms: Terms) -> Result<u64, Error>;
    fn get(env: Env, drop_id: u64) -> Option<Drop>;
    fn has_claimed(env: Env, drop_id: u64, claimant: Address) -> bool;
    fn claim(
        env: Env,
        drop_id: u64,
        claimant: Address,
        secret_preimage: Option<CodeProof>,
        link_sig: Option<BytesN<64>>,
    ) -> Result<i128, Error>;
    fn clawback(env: Env, drop_id: u64, proof: Option<Proof>) -> Result<i128, Error>;
}
