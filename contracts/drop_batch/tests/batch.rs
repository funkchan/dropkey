use drop_batch::{Batch, BatchClient};
use drop_vault::{Terms, Vault, VaultClient};
use soroban_sdk::{
    testutils::{Address as _, MockAuth, MockAuthInvoke},
    token, vec, Address, BytesN, Env, IntoVal, Val, Vec,
};

struct Fixture {
    e: Env,
    vault: Address,
    batch: Address,
    creator: Address,
    asset: Address,
}
impl Fixture {
    fn new() -> Self {
        let e = Env::default();
        let creator = Address::generate(&e);
        let asset = e
            .register_stellar_asset_contract_v2(Address::generate(&e))
            .address();
        e.mock_all_auths();
        token::StellarAssetClient::new(&e, &asset).mint(&creator, &1000);
        let vault = e.register(Vault, (vec![&e, asset.clone()],));
        let batch = e.register(Batch, ());
        Self {
            e,
            vault,
            batch,
            creator,
            asset,
        }
    }
    fn terms(&self, per_slot: i128, slots: u32) -> Terms {
        Terms {
            asset: self.asset.clone(),
            per_slot,
            occasion: 0,
            slots,
            expires_ms: 10000,
            metadata_hash: BytesN::from_array(&self.e, &[0; 32]),
            link_key: None,
            code_hash: None,
            blend: false,
            pq_key: None,
        }
    }
    fn balance(&self, a: &Address) -> i128 {
        token::Client::new(&self.e, &self.asset).balance(a)
    }
    fn list(&self, terms: &[Terms]) -> Vec<Val> {
        let mut list = vec![&self.e];
        for t in terms {
            list.push_back(t.clone().into_val(&self.e));
        }
        list
    }
}

#[test]
fn creates_every_drop_for_the_creator() {
    let f = Fixture::new();
    let drops = f.list(&[f.terms(100, 2), f.terms(50, 1), f.terms(7, 3)]);
    let ids = BatchClient::new(&f.e, &f.batch).create(&f.creator, &f.vault, &drops);
    let vault = VaultClient::new(&f.e, &f.vault);
    assert_eq!(ids.len(), 3);
    assert_eq!(vault.count(&f.creator), 3);
    for (i, id) in ids.iter().enumerate() {
        assert_eq!(vault.owned(&f.creator, &(i as u32)), Some(id));
        assert_eq!(vault.get(&id).unwrap().creator, f.creator);
    }
    assert_eq!(f.balance(&f.creator), 1000 - 200 - 50 - 21);
    assert_eq!(f.balance(&f.vault), 271);
    assert_eq!(f.balance(&f.batch), 0);
}

#[test]
fn one_bad_drop_creates_none() {
    let f = Fixture::new();
    let client = BatchClient::new(&f.e, &f.batch);
    for bad in [f.terms(0, 1), f.terms(1000, 1)] {
        let drops = f.list(&[f.terms(100, 1), bad]);
        assert!(client
            .try_create(&f.creator, &f.vault, &drops)
            .is_err());
        assert_eq!(VaultClient::new(&f.e, &f.vault).count(&f.creator), 0);
        assert_eq!(f.balance(&f.creator), 1000);
        assert_eq!(f.balance(&f.vault), 0);
    }
}

#[test]
fn approving_only_the_outer_call_moves_nothing() {
    let f = Fixture::new();
    let drops = f.list(&[f.terms(100, 1)]);
    let client = BatchClient::new(&f.e, &f.batch);
    f.e.set_auths(&[]);
    assert!(client.try_create(&f.creator, &f.vault, &drops).is_err());
    let invoke = MockAuthInvoke {
        contract: &f.batch,
        fn_name: "create",
        args: (f.creator.clone(), f.vault.clone(), drops.clone()).into_val(&f.e),
        sub_invokes: &[],
    };
    let auth = [MockAuth {
        address: &f.creator,
        invoke: &invoke,
    }];
    assert!(client
        .mock_auths(&auth)
        .try_create(&f.creator, &f.vault, &drops)
        .is_err());
    assert_eq!(f.balance(&f.creator), 1000);
}
