#![no_std]
pub mod math;
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, xdr::ToXdr, Address,
    Bytes, BytesN, Env, Symbol, Vec,
};

#[contracttype]
#[derive(Clone)]
pub struct Terms {
    pub asset: Address,
    pub occasion: u32,
    pub per_slot: i128,
    pub slots: u32,
    pub expires_ms: u64,
    pub metadata_hash: BytesN<32>,
    pub link_key: Option<BytesN<32>>,
    pub code_hash: Option<BytesN<32>>,
    pub blend: bool,
    pub pq_key: Option<BytesN<1952>>,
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
    Assets,
    Busy,
    Count(Address),
    Owned(Address, u32),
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
    pub signature: BytesN<3309>,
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
    TooEarly = 10,
    Overflow = 11,
    Reentrant = 12,
}

#[contractevent(topics = ["DropCreated"])]
pub struct DropCreated {
    #[topic]
    pub id: u64,
    #[topic]
    pub creator: Address,
    pub asset: Address,
    pub per_slot: i128,
    pub slots: u32,
    pub expires_ms: u64,
    pub metadata_hash: BytesN<32>,
}
#[contractevent(topics = ["DropClaimed"])]
pub struct DropClaimed {
    #[topic]
    pub id: u64,
    #[topic]
    pub claimant: Address,
    pub asset: Address,
    pub paid: i128,
    pub remaining: u32,
}
#[contractevent(topics = ["DropClawedBack"])]
pub struct DropClawedBack {
    #[topic]
    pub id: u64,
    #[topic]
    pub creator: Address,
    pub asset: Address,
    pub paid: i128,
}

#[contract]
pub struct Vault;

// All state and nested calls roll back on Err or host trap.
fn guarded<T>(env: &Env, f: impl FnOnce() -> Result<T, Error>) -> Result<T, Error> {
    let store = env.storage().instance();
    if store.has(&Key::Busy) {
        return Err(Error::Reentrant);
    }
    store.set(&Key::Busy, &true);
    let result = f();
    store.remove(&Key::Busy);
    result
}

fn now(env: &Env) -> Result<u64, Error> {
    env.ledger()
        .timestamp()
        .checked_mul(1000)
        .ok_or(Error::Overflow)
}

fn open(env: &Env, id: u64) -> Result<Drop, Error> {
    let drop = Vault::get(env.clone(), id).ok_or(Error::Missing)?;
    if !matches!(drop.status, Status::Open) || drop.remaining == 0 {
        return Err(Error::Closed);
    }
    Ok(drop)
}

fn move_exact(
    env: &Env,
    asset: &Address,
    from: &Address,
    to: &Address,
    amount: i128,
) -> Result<(), Error> {
    if from == to || amount <= 0 {
        return Err(Error::SettlementFailed);
    }
    let token = token::Client::new(env, asset);
    let before = token.balance(to);
    token.transfer(from, to, &amount);
    if token.balance(to).checked_sub(before) != Some(amount) {
        return Err(Error::SettlementFailed);
    }
    Ok(())
}

fn message(env: &Env, domain: &str, id: u64, who: &Address) -> Bytes {
    (
        Symbol::new(env, domain),
        env.ledger().network_id(),
        env.current_contract_address(),
        id,
        who.clone(),
    )
        .to_xdr(env)
}

fn gates(
    env: &Env,
    terms: &Terms,
    id: u64,
    who: &Address,
    code: Option<CodeProof>,
    sig: Option<BytesN<64>>,
) -> Result<(), Error> {
    match (&terms.link_key, sig) {
        (Some(key), Some(s)) => {
            env.crypto()
                .ed25519_verify(key, &message(env, "dropkey_link_v1", id, who), &s)
        }
        (None, None) => (),
        _ => return Err(Error::InvalidGate),
    }
    match (&terms.code_hash, code) {
        (Some(hash), Some(p))
            if env.crypto().sha256(&p.public_key.clone().into()).to_bytes() == *hash =>
        {
            env.crypto().ed25519_verify(
                &p.public_key,
                &message(env, "dropkey_code_v1", id, who),
                &p.signature,
            )
        }
        (None, None) => (),
        _ => return Err(Error::InvalidGate),
    }
    Ok(())
}

fn authorize_return(drop: &Drop, proof: Option<Proof>) -> Result<(), Error> {
    drop.creator.require_auth();
    // Phase 3 must verify the stored key over reconstructed state here.
    if drop.terms.pq_key.is_some() || proof.is_some() {
        return Err(Error::InvalidProof);
    }
    Ok(())
}

#[contractimpl]
impl Vault {
    pub fn __constructor(env: Env, assets: Vec<Address>) {
        assert!(!assets.is_empty() && assets.len() <= 3);
        env.storage().instance().set(&Key::Assets, &assets);
    }

    pub fn assets(env: Env) -> Vec<Address> {
        env.storage().instance().get(&Key::Assets).unwrap()
    }

    pub fn get(env: Env, drop_id: u64) -> Option<Drop> {
        env.storage().persistent().get(&Key::Record(drop_id))
    }

    pub fn has_claimed(env: Env, drop_id: u64, claimant: Address) -> bool {
        env.storage()
            .persistent()
            .has(&Key::Claimed(drop_id, claimant))
    }

    pub fn count(env: Env, creator: Address) -> u32 {
        env.storage()
            .persistent()
            .get(&Key::Count(creator))
            .unwrap_or(0)
    }

    pub fn owned(env: Env, creator: Address, index: u32) -> Option<u64> {
        env.storage().persistent().get(&Key::Owned(creator, index))
    }

    pub fn create(env: Env, creator: Address, terms: Terms) -> Result<u64, Error> {
        guarded(&env, || {
            creator.require_auth();
            if terms.occasion > 3
                || terms.blend
                || terms.pq_key.is_some()
                || terms.per_slot <= 0
                || terms.slots == 0
                || terms.expires_ms % 1000 != 0
                || terms.expires_ms <= now(&env)?
            {
                return Err(Error::InvalidTerms);
            }
            if !Self::assets(env.clone()).contains(&terms.asset) {
                return Err(Error::UnsupportedAsset);
            }
            let total = math::funding(terms.per_slot, terms.slots).ok_or(Error::Overflow)?;
            let instance = env.storage().instance();
            let id: u64 = instance.get(&Key::NextId).unwrap_or(1);
            instance.set(&Key::NextId, &id.checked_add(1).ok_or(Error::Overflow)?);
            let index = Self::count(env.clone(), creator.clone());
            let storage = env.storage().persistent();
            storage.set(
                &Key::Count(creator.clone()),
                &index.checked_add(1).ok_or(Error::Overflow)?,
            );
            storage.set(&Key::Owned(creator.clone(), index), &id);
            move_exact(
                &env,
                &terms.asset,
                &creator,
                &env.current_contract_address(),
                total,
            )?;
            storage.set(
                &Key::Record(id),
                &Drop {
                    creator: creator.clone(),
                    remaining: terms.slots,
                    terms: terms.clone(),
                    units: total,
                    status: Status::Open,
                },
            );
            DropCreated {
                id,
                creator,
                asset: terms.asset,
                per_slot: terms.per_slot,
                slots: terms.slots,
                expires_ms: terms.expires_ms,
                metadata_hash: terms.metadata_hash,
            }
            .publish(&env);
            Ok(id)
        })
    }

    pub fn claim(
        env: Env,
        drop_id: u64,
        claimant: Address,
        secret_preimage: Option<CodeProof>,
        link_sig: Option<BytesN<64>>,
    ) -> Result<i128, Error> {
        guarded(&env, || {
            claimant.require_auth();
            let mut d = open(&env, drop_id)?;
            if now(&env)? >= d.terms.expires_ms {
                return Err(Error::Expired);
            }
            let marker = Key::Claimed(drop_id, claimant.clone());
            let store = env.storage().persistent();
            if store.has(&marker) {
                return Err(Error::AlreadyClaimed);
            }
            gates(
                &env,
                &d.terms,
                drop_id,
                &claimant,
                secret_preimage,
                link_sig,
            )?;
            let paid = d.terms.per_slot;
            d.remaining = d.remaining.checked_sub(1).ok_or(Error::Overflow)?;
            d.units = d.units.checked_sub(paid).ok_or(Error::Overflow)?;
            if d.remaining == 0 {
                d.status = Status::Filled;
            }
            store.set(&marker, &true);
            store.set(&Key::Record(drop_id), &d);
            move_exact(
                &env,
                &d.terms.asset,
                &env.current_contract_address(),
                &claimant,
                paid,
            )?;
            DropClaimed {
                id: drop_id,
                claimant,
                asset: d.terms.asset,
                paid,
                remaining: d.remaining,
            }
            .publish(&env);
            Ok(paid)
        })
    }

    pub fn clawback(env: Env, drop_id: u64, proof: Option<Proof>) -> Result<i128, Error> {
        guarded(&env, || {
            let mut d = open(&env, drop_id)?;
            if now(&env)? < d.terms.expires_ms {
                return Err(Error::TooEarly);
            }
            authorize_return(&d, proof)?;
            let paid = d.units;
            d.units = 0;
            d.remaining = 0;
            d.status = Status::Returned;
            env.storage().persistent().set(&Key::Record(drop_id), &d);
            move_exact(
                &env,
                &d.terms.asset,
                &env.current_contract_address(),
                &d.creator,
                paid,
            )?;
            DropClawedBack {
                id: drop_id,
                creator: d.creator,
                asset: d.terms.asset,
                paid,
            }
            .publish(&env);
            Ok(paid)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::{testutils::Address as _, vec};

    #[test]
    fn nested_mutation_rejected_and_lock_released() {
        let e = Env::default();
        let id = e.register(Vault, (vec![&e, Address::generate(&e)],));
        e.as_contract(&id, || {
            assert_eq!(
                guarded(&e, || guarded(&e, || Ok(()))),
                Err(Error::Reentrant)
            );
            assert_eq!(guarded(&e, || Ok(())), Ok(()));
        });
    }
}
