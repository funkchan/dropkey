use drop_vault::{Error, Status, Terms, Vault, VaultClient};
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token, vec,
    xdr::ToXdr,
    Address, BytesN, Env, Symbol,
};

struct Fixture {
    e: Env,
    vault: Address,
    creator: Address,
    terms: Terms,
}
impl Fixture {
    fn new(slots: u32) -> Self {
        let e = Env::default();
        e.mock_all_auths();
        let creator = Address::generate(&e);
        let asset = e
            .register_stellar_asset_contract_v2(Address::generate(&e))
            .address();
        token::StellarAssetClient::new(&e, &asset).mint(&creator, &1000);
        let vault = e.register(Vault, (vec![&e, asset.clone()],));
        let terms = Terms {
            asset,
            per_slot: 100,
            occasion: 0,
            slots,
            expires_ms: 10000,
            metadata_hash: BytesN::from_array(&e, &[0; 32]),
            link_key: None,
            code_hash: None,
            blend: false,
            pq_key: None,
        };
        Self {
            e,
            vault,
            creator,
            terms,
        }
    }
    fn client(&self) -> VaultClient<'_> {
        VaultClient::new(&self.e, &self.vault)
    }
    fn balance(&self, a: &Address) -> i128 {
        token::Client::new(&self.e, &self.terms.asset).balance(a)
    }
    fn create(&self) -> u64 {
        self.client().create(&self.creator, &self.terms)
    }
}

#[test]
fn single_and_creator_index() {
    let f = Fixture::new(1);
    let c = f.client();
    let id = f.create();
    assert_eq!(c.count(&f.creator), 1);
    assert_eq!(c.owned(&f.creator, &0), Some(id));
    assert_eq!(f.balance(&f.creator), 900);
    assert_eq!(f.balance(&f.vault), 100);
    let a = Address::generate(&f.e);
    assert_eq!(c.claim(&id, &a, &None, &None), 100);
    assert_eq!(f.balance(&a), 100);
    assert!(matches!(c.get(&id).unwrap().status, Status::Filled));
    assert_eq!(c.try_claim(&id, &a, &None, &None), Err(Ok(Error::Closed)));
}

#[test]
fn multiple_winners_expiry_and_residual() {
    let f = Fixture::new(3);
    let c = f.client();
    let id = f.create();
    let a = Address::generate(&f.e);
    c.claim(&id, &a, &None, &None);
    assert!(c.has_claimed(&id, &a));
    assert_eq!(
        c.try_claim(&id, &a, &None, &None),
        Err(Ok(Error::AlreadyClaimed))
    );
    c.claim(&id, &Address::generate(&f.e), &None, &None);
    assert_eq!(c.get(&id).unwrap().remaining, 1);
    assert_eq!(c.try_clawback(&id, &None), Err(Ok(Error::TooEarly)));
    f.e.ledger().set_timestamp(10);
    assert_eq!(
        c.try_claim(&id, &Address::generate(&f.e), &None, &None),
        Err(Ok(Error::Expired))
    );
    assert_eq!(c.clawback(&id, &None), 100);
    assert_eq!(f.balance(&f.creator), 800);
    assert_eq!(f.balance(&f.vault), 0);
    assert_eq!(c.try_clawback(&id, &None), Err(Ok(Error::Closed)));
}

#[test]
fn recipient_and_drop_bound() {
    let mut f = Fixture::new(1);
    let key = SigningKey::from_bytes(&[17; 32]);
    f.terms.link_key = Some(BytesN::from_array(&f.e, &key.verifying_key().to_bytes()));
    let id = f.create();
    let other = f.create();
    let c = f.client();
    let a = Address::generate(&f.e);
    let msg = (
        Symbol::new(&f.e, "dropkey_link_v1"),
        f.e.ledger().network_id(),
        f.vault.clone(),
        id,
        a.clone(),
    )
        .to_xdr(&f.e);
    let sig = Some(BytesN::from_array(
        &f.e,
        &key.sign(&msg.iter().collect::<Vec<u8>>()).to_bytes(),
    ));
    assert_eq!(
        c.try_claim(&id, &a, &None, &None),
        Err(Ok(Error::InvalidGate))
    );
    assert!(c
        .try_claim(&id, &Address::generate(&f.e), &None, &sig)
        .is_err());
    assert!(c.try_claim(&other, &a, &None, &sig).is_err());
    assert_eq!(f.balance(&f.vault), 200);
    assert_eq!(c.claim(&id, &a, &None, &sig), 100);
}

#[test]
fn require_real_auth_when_no_test_authorizations_are_supplied() {
    let f = Fixture::new(1);
    let id = f.create();
    f.e.set_auths(&[]);
    let c = f.client();
    assert!(c.try_create(&f.creator, &f.terms).is_err());
    assert!(c
        .try_claim(&id, &Address::generate(&f.e), &None, &None)
        .is_err());
    f.e.ledger().set_timestamp(11);
    assert!(c.try_clawback(&id, &None).is_err());
    assert_eq!(f.balance(&f.vault), 100);
}

#[test]
fn invalid_terms_and_insufficient_balance_do_not_allocate_ids() {
    let mut f = Fixture::new(2);
    f.terms.per_slot = i128::MAX;
    assert_eq!(
        f.client().try_create(&f.creator, &f.terms),
        Err(Ok(Error::Overflow))
    );
    f.terms.per_slot = 501;
    assert!(f.client().try_create(&f.creator, &f.terms).is_err());
    f.terms.blend = true;
    assert_eq!(
        f.client().try_create(&f.creator, &f.terms),
        Err(Ok(Error::InvalidTerms))
    );
    f.terms.blend = false;
    f.terms.asset = Address::generate(&f.e);
    assert_eq!(
        f.client().try_create(&f.creator, &f.terms),
        Err(Ok(Error::UnsupportedAsset))
    );
    assert_eq!(f.client().count(&f.creator), 0);
}
