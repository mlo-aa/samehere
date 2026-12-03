#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{token, vec, Address, BytesN, Env};

struct Setup {
    env: Env,
    client: TreasuryClient<'static>,
    asset: Address,
    admins: std::vec::Vec<Address>,
}

fn memo(env: &Env, b: u8) -> BytesN<32> {
    BytesN::from_array(env, &[b; 32])
}

/// `members` admins on-chain at start, `threshold` approvals, and the declared team 2-of-3.
fn setup(members: usize, threshold: u32) -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    let issuer = Address::generate(&env);
    let asset = env.register_stellar_asset_contract_v2(issuer).address();
    let admins: std::vec::Vec<Address> = (0..3).map(|_| Address::generate(&env)).collect();
    let id = env.register(Treasury, ());
    let client = TreasuryClient::new(&env, &id);
    let mut v = Vec::new(&env);
    for a in admins.iter().take(members) {
        v.push_back(a.clone());
    }
    client.initialize(&v, &threshold, &asset, &2, &3);
    // fund the treasury with 1000 units through the asset's SAC
    token::StellarAssetClient::new(&env, &asset).mint(&id, &1000);
    // the client borrows env: leak a clone so the struct can own it
    let env2 = env.clone();
    let client: TreasuryClient<'static> = unsafe { core::mem::transmute(client) };
    Setup { env: env2, client, asset, admins }
}

fn balance(s: &Setup, who: &Address) -> i128 {
    token::Client::new(&s.env, &s.asset).balance(who)
}

#[test]
fn full_team_two_approvals_pay_exactly_the_proposal() {
    let s = setup(3, 2);
    let to = Address::generate(&s.env);
    let id = s.client.propose(&s.admins[0], &to, &300, &memo(&s.env, 7));
    assert_eq!(id, 1);
    s.client.approve(&s.admins[0], &id);
    // one approval is not enough: it cannot be executed
    assert_eq!(s.client.try_execute(&s.admins[0], &id), Err(Ok(Error::NotApproved)));
    s.client.approve(&s.admins[1], &id);
    assert_eq!(s.client.get_proposal(&id).status, APPROVED);
    s.client.execute(&s.admins[2], &id);
    assert_eq!(balance(&s, &to), 300);
    assert_eq!(s.client.get_proposal(&id).status, EXECUTED);
    // only once
    assert_eq!(s.client.try_execute(&s.admins[0], &id), Err(Ok(Error::NotApproved)));
}

#[test]
fn nobody_moves_money_alone() {
    let s = setup(3, 2);
    let to = Address::generate(&s.env);
    let id = s.client.propose(&s.admins[0], &to, &100, &memo(&s.env, 1));
    s.client.approve(&s.admins[0], &id);
    // the same admin cannot vote twice
    assert_eq!(s.client.try_approve(&s.admins[0], &id), Err(Ok(Error::AlreadyVoted)));
    assert_eq!(balance(&s, &to), 0);
}

#[test]
fn outsiders_cannot_propose_vote_or_execute() {
    let s = setup(3, 2);
    let outsider = Address::generate(&s.env);
    let to = Address::generate(&s.env);
    assert_eq!(s.client.try_propose(&outsider, &to, &1, &memo(&s.env, 0)), Err(Ok(Error::NotAdmin)));
    let id = s.client.propose(&s.admins[0], &to, &1, &memo(&s.env, 0));
    assert_eq!(s.client.try_approve(&outsider, &id), Err(Ok(Error::NotAdmin)));
    assert_eq!(s.client.try_reject(&outsider, &id), Err(Ok(Error::NotAdmin)));
    assert_eq!(s.client.try_execute(&outsider, &id), Err(Ok(Error::NotAdmin)));
}

#[test]
fn an_incomplete_team_cannot_propose_or_execute() {
    // lone creator at threshold 1, but the organization declares 2-of-3
    let s = setup(1, 1);
    let to = Address::generate(&s.env);
    assert_eq!(s.client.try_propose(&s.admins[0], &to, &10, &memo(&s.env, 0)), Err(Ok(Error::TeamNotReady)));
    // 3 members at threshold 1 is not ready either
    let s = setup(3, 1);
    let to = Address::generate(&s.env); // addresses belong to their Env: make a new one
    assert_eq!(s.client.try_propose(&s.admins[0], &to, &10, &memo(&s.env, 0)), Err(Ok(Error::TeamNotReady)));
}

#[test]
fn rejection_closes_a_proposal_that_cannot_reach_the_threshold() {
    let s = setup(3, 2);
    let to = Address::generate(&s.env);
    let id = s.client.propose(&s.admins[0], &to, &10, &memo(&s.env, 0));
    s.client.reject(&s.admins[0], &id);
    assert_eq!(s.client.get_proposal(&id).status, ACTIVE); // 1 rejection: two approvals are still possible
    s.client.reject(&s.admins[1], &id);
    assert_eq!(s.client.get_proposal(&id).status, REJECTED);
    assert_eq!(s.client.try_approve(&s.admins[2], &id), Err(Ok(Error::NotActive)));
}

#[test]
fn bad_amounts_and_unknown_proposals() {
    let s = setup(3, 2);
    let to = Address::generate(&s.env);
    assert_eq!(s.client.try_propose(&s.admins[0], &to, &0, &memo(&s.env, 0)), Err(Ok(Error::InvalidAmount)));
    assert_eq!(s.client.try_propose(&s.admins[0], &to, &-5, &memo(&s.env, 0)), Err(Ok(Error::InvalidAmount)));
    assert_eq!(s.client.try_approve(&s.admins[0], &99), Err(Ok(Error::NoSuchProposal)));
}

#[test]
fn team_bootstrap_1_to_2_to_3_then_payments_work() {
    let s = setup(1, 1);
    // 2nd member: threshold stays 1
    s.client.add_member(&s.admins[0], &s.admins[1], &None);
    assert_eq!(s.client.get_config().threshold, 1);
    // the LAST seat must come in together with the declared threshold
    assert_eq!(s.client.try_add_member(&s.admins[0], &s.admins[2], &None), Err(Ok(Error::InvalidTeamChange)));
    assert_eq!(s.client.try_add_member(&s.admins[0], &s.admins[2], &Some(1)), Err(Ok(Error::InvalidTeamChange)));
    s.client.add_member(&s.admins[1], &s.admins[2], &Some(2));
    let c = s.client.get_config();
    assert_eq!((c.admins.len(), c.threshold), (3, 2));
    // payments are on now
    let to = Address::generate(&s.env);
    let id = s.client.propose(&s.admins[0], &to, &50, &memo(&s.env, 9));
    s.client.approve(&s.admins[0], &id);
    s.client.approve(&s.admins[2], &id);
    s.client.execute(&s.admins[1], &id);
    assert_eq!(balance(&s, &to), 50);
}

#[test]
fn add_member_rules() {
    let s = setup(1, 1);
    let outsider = Address::generate(&s.env);
    assert_eq!(s.client.try_add_member(&outsider, &s.admins[1], &None), Err(Ok(Error::NotAdmin)));
    assert_eq!(s.client.try_add_member(&s.admins[0], &s.admins[0], &None), Err(Ok(Error::AlreadyMember)));
    assert_eq!(s.client.try_add_member(&s.admins[0], &s.admins[1], &Some(3)), Err(Ok(Error::InvalidTeamChange)));
    // no seat beyond the declared team (3)
    let s = setup(3, 2);
    assert_eq!(s.client.try_add_member(&s.admins[0], &Address::generate(&s.env), &None), Err(Ok(Error::NotBootstrap)));
    // a full team at threshold 1 has no free seat either
    let s = setup(3, 1);
    assert_eq!(s.client.try_add_member(&s.admins[0], &Address::generate(&s.env), &None), Err(Ok(Error::NoFreeSeat)));
}

#[test]
fn a_stuck_full_team_is_fixed_with_one_threshold_change() {
    let s = setup(3, 1);
    assert_eq!(s.client.try_set_threshold(&s.admins[0], &1), Err(Ok(Error::InvalidTeamChange)));
    s.client.set_threshold(&s.admins[0], &2);
    assert_eq!(s.client.get_config().threshold, 2);
    // once fixed it cannot be changed alone again
    assert_eq!(s.client.try_set_threshold(&s.admins[0], &2), Err(Ok(Error::NotBootstrap)));
    // and a team that is not full cannot use it
    let s = setup(2, 1);
    assert_eq!(s.client.try_set_threshold(&s.admins[0], &2), Err(Ok(Error::InvalidTeamChange)));
}

#[test]
fn initialize_validates_and_runs_once() {
    let env = Env::default();
    env.mock_all_auths();
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    let id = env.register(Treasury, ());
    let c = TreasuryClient::new(&env, &id);
    let a = Address::generate(&env);
    let b = Address::generate(&env);
    assert_eq!(c.try_initialize(&vec![&env], &1, &asset, &2, &3), Err(Ok(Error::InvalidConfig)));
    assert_eq!(c.try_initialize(&vec![&env, a.clone()], &2, &asset, &2, &3), Err(Ok(Error::InvalidConfig)));
    assert_eq!(c.try_initialize(&vec![&env, a.clone(), a.clone()], &1, &asset, &2, &3), Err(Ok(Error::InvalidConfig)));
    assert_eq!(c.try_initialize(&vec![&env, a.clone()], &1, &asset, &4, &3), Err(Ok(Error::InvalidConfig)));
    c.initialize(&vec![&env, a.clone(), b.clone()], &1, &asset, &2, &3);
    assert_eq!(c.try_initialize(&vec![&env, a], &1, &asset, &2, &3), Err(Ok(Error::AlreadyInitialized)));
    assert_eq!(c.get_config().admins.len(), 2);
}

#[test]
fn a_proposal_cannot_pay_more_than_the_treasury_has() {
    let s = setup(3, 2);
    let to = Address::generate(&s.env);
    let id = s.client.propose(&s.admins[0], &to, &5000, &memo(&s.env, 0));
    s.client.approve(&s.admins[0], &id);
    s.client.approve(&s.admins[1], &id);
    // the asset contract refuses the transfer, and the whole call (including the state change) rolls back
    assert!(s.client.try_execute(&s.admins[0], &id).is_err());
    assert_eq!(s.client.get_proposal(&id).status, APPROVED);
}
