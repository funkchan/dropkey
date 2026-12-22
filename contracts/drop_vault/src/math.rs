pub fn funding(amount: i128, slots: u32) -> Option<i128> {
    if amount <= 0 || slots == 0 {
        return None;
    }
    amount.checked_mul(i128::from(slots))
}

/// Divide remaining shares again after each redemption. The final slot takes all dust.
pub fn redeem_units(units: i128, remaining: u32) -> Option<i128> {
    let part = units.checked_div(i128::from(remaining))?;
    (part > 0).then_some(part)
}

#[test]
fn funding_bounds() {
    assert_eq!(funding(i128::MAX, 2), None);
    assert_eq!(funding(0, 1), None);
    assert_eq!(funding(4, 0), None);
    assert_eq!(funding(7, 3), Some(21));
}

#[test]
fn conserve_shares() {
    assert_eq!(redeem_units(1, 2), None);
    assert_eq!(redeem_units(1, 0), None);
    for slots in 1..100 {
        let mut units = 101;
        for n in (1..=slots).rev() {
            units -= redeem_units(units, n).unwrap();
        }
        assert_eq!(units, 0);
    }
}
