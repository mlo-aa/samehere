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
    Setup {
        env: env2,
        client,
        asset,
        admins,
    }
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
    assert_eq!(
        s.client.try_execute(&s.admins[0], &id),
        Err(Ok(Error::NotApproved))
    );
    s.client.approve(&s.admins[1], &id);
    assert_eq!(s.client.get_proposal(&id).status, APPROVED);
    s.client.execute(&s.admins[2], &id);
    assert_eq!(balance(&s, &to), 300);
    assert_eq!(s.client.get_proposal(&id).status, EXECUTED);
    // only once
    assert_eq!(
        s.client.try_execute(&s.admins[0], &id),
        Err(Ok(Error::NotApproved))
    );
}

#[test]
fn nobody_moves_money_alone() {
    let s = setup(3, 2);
    let to = Address::generate(&s.env);
    let id = s.client.propose(&s.admins[0], &to, &100, &memo(&s.env, 1));
    s.client.approve(&s.admins[0], &id);
    // the same admin cannot vote twice
    assert_eq!(
        s.client.try_approve(&s.admins[0], &id),
        Err(Ok(Error::AlreadyVoted))
    );
    assert_eq!(balance(&s, &to), 0);
}

#[test]
fn outsiders_cannot_propose_vote_or_execute() {
    let s = setup(3, 2);
    let outsider = Address::generate(&s.env);
    let to = Address::generate(&s.env);
    assert_eq!(
        s.client.try_propose(&outsider, &to, &1, &memo(&s.env, 0)),
        Err(Ok(Error::NotAdmin))
    );
    let id = s.client.propose(&s.admins[0], &to, &1, &memo(&s.env, 0));
    assert_eq!(
        s.client.try_approve(&outsider, &id),
        Err(Ok(Error::NotAdmin))
    );
    assert_eq!(
        s.client.try_reject(&outsider, &id),
        Err(Ok(Error::NotAdmin))
    );
    assert_eq!(
        s.client.try_execute(&outsider, &id),
        Err(Ok(Error::NotAdmin))
    );
}

#[test]
fn an_incomplete_team_cannot_propose_or_execute() {
    // lone creator at threshold 1, but the organization declares 2-of-3
    let s = setup(1, 1);
    let to = Address::generate(&s.env);
    assert_eq!(
        s.client
            .try_propose(&s.admins[0], &to, &10, &memo(&s.env, 0)),
        Err(Ok(Error::TeamNotReady))
    );
    // 3 members at threshold 1 is not ready either
    let s = setup(3, 1);
    let to = Address::generate(&s.env); // addresses belong to their Env: make a new one
    assert_eq!(
        s.client
            .try_propose(&s.admins[0], &to, &10, &memo(&s.env, 0)),
        Err(Ok(Error::TeamNotReady))
    );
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
    assert_eq!(
        s.client.try_approve(&s.admins[2], &id),
        Err(Ok(Error::NotActive))
    );
}

#[test]
fn bad_amounts_and_unknown_proposals() {
    let s = setup(3, 2);
    let to = Address::generate(&s.env);
    assert_eq!(
        s.client
            .try_propose(&s.admins[0], &to, &0, &memo(&s.env, 0)),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        s.client
            .try_propose(&s.admins[0], &to, &-5, &memo(&s.env, 0)),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        s.client.try_approve(&s.admins[0], &99),
        Err(Ok(Error::NoSuchProposal))
    );
}

#[test]
fn team_bootstrap_1_to_2_to_3_then_payments_work() {
    let s = setup(1, 1);
    // 2nd member: threshold stays 1
    s.client.add_member(&s.admins[0], &s.admins[1], &None);
    assert_eq!(s.client.get_config().threshold, 1);
    // the LAST seat must come in together with the declared threshold
    assert_eq!(
        s.client.try_add_member(&s.admins[0], &s.admins[2], &None),
        Err(Ok(Error::InvalidTeamChange))
    );
    assert_eq!(
        s.client
            .try_add_member(&s.admins[0], &s.admins[2], &Some(1)),
        Err(Ok(Error::InvalidTeamChange))
    );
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
    assert_eq!(
        s.client.try_add_member(&outsider, &s.admins[1], &None),
        Err(Ok(Error::NotAdmin))
    );
    assert_eq!(
        s.client.try_add_member(&s.admins[0], &s.admins[0], &None),
        Err(Ok(Error::AlreadyMember))
    );
    assert_eq!(
        s.client
            .try_add_member(&s.admins[0], &s.admins[1], &Some(3)),
        Err(Ok(Error::InvalidTeamChange))
    );
    // no seat beyond the declared team (3)
    let s = setup(3, 2);
    assert_eq!(
        s.client
            .try_add_member(&s.admins[0], &Address::generate(&s.env), &None),
        Err(Ok(Error::NotBootstrap))
    );
    // a full team at threshold 1 has no free seat either
    let s = setup(3, 1);
    assert_eq!(
        s.client
            .try_add_member(&s.admins[0], &Address::generate(&s.env), &None),
        Err(Ok(Error::NoFreeSeat))
    );
}

#[test]
fn a_stuck_full_team_is_fixed_with_one_threshold_change() {
    let s = setup(3, 1);
    assert_eq!(
        s.client.try_set_threshold(&s.admins[0], &1),
        Err(Ok(Error::InvalidTeamChange))
    );
    s.client.set_threshold(&s.admins[0], &2);
    assert_eq!(s.client.get_config().threshold, 2);
    // once fixed it cannot be changed alone again
    assert_eq!(
        s.client.try_set_threshold(&s.admins[0], &2),
        Err(Ok(Error::NotBootstrap))
    );
    // and a team that is not full cannot use it
    let s = setup(2, 1);
    assert_eq!(
        s.client.try_set_threshold(&s.admins[0], &2),
        Err(Ok(Error::InvalidTeamChange))
    );
}

#[test]
fn initialize_validates_and_runs_once() {
    let env = Env::default();
    env.mock_all_auths();
    let asset = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let id = env.register(Treasury, ());
    let c = TreasuryClient::new(&env, &id);
    let a = Address::generate(&env);
    let b = Address::generate(&env);
    assert_eq!(
        c.try_initialize(&vec![&env], &1, &asset, &2, &3),
        Err(Ok(Error::InvalidConfig))
    );
    assert_eq!(
        c.try_initialize(&vec![&env, a.clone()], &2, &asset, &2, &3),
        Err(Ok(Error::InvalidConfig))
    );
    assert_eq!(
        c.try_initialize(&vec![&env, a.clone(), a.clone()], &1, &asset, &2, &3),
        Err(Ok(Error::InvalidConfig))
    );
    assert_eq!(
        c.try_initialize(&vec![&env, a.clone()], &1, &asset, &4, &3),
        Err(Ok(Error::InvalidConfig))
    );
    c.initialize(&vec![&env, a.clone(), b.clone()], &1, &asset, &2, &3);
    assert_eq!(
        c.try_initialize(&vec![&env, a], &1, &asset, &2, &3),
        Err(Ok(Error::AlreadyInitialized))
    );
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

// ---------------------------------------------------------------- v2: team rotation, upgrade, emergency recovery
use soroban_sdk::testutils::{Ledger, LedgerInfo};

fn approve_all(s: &Setup, id: u64, voters: &[usize]) {
    for &i in voters {
        s.client.approve(&s.admins[i], &id);
    }
}

fn advance(s: &Setup, secs: u64) {
    let mut li: LedgerInfo = s.env.ledger().get();
    li.timestamp += secs;
    s.env.ledger().set(li);
}

#[test]
fn version_matches_the_build_and_the_owner_is_the_first_admin() {
    let s = setup(3, 2);
    assert_eq!(s.client.version(), if cfg!(feature = "v3") { 3 } else { 2 });
    assert_eq!(s.client.get_config().owner, s.admins[0]);
    assert_eq!(s.client.get_config().epoch, 0);
}

#[test]
fn any_admin_proposes_a_replacement_and_the_threshold_applies_it() {
    let s = setup(3, 2);
    let newcomer = Address::generate(&s.env);
    // a stranger cannot propose
    assert_eq!(
        s.client
            .try_propose_replace(&newcomer, &s.admins[2], &newcomer),
        Err(Ok(Error::NotAdmin))
    );
    // admin 1 (not the owner) proposes to replace admin 2
    let id = s
        .client
        .propose_replace(&s.admins[1], &s.admins[2], &newcomer);
    assert_eq!(s.client.get_proposal(&id).kind, REPLACE);
    assert_eq!(
        s.client.try_execute(&s.admins[0], &id),
        Err(Ok(Error::NotApproved))
    );
    approve_all(&s, id, &[0, 1]);
    s.client.execute(&s.admins[0], &id);
    let c = s.client.get_config();
    assert_eq!(c.threshold, 2);
    assert!(c.admins.contains(&newcomer));
    assert!(!c.admins.contains(&s.admins[2]));
    assert_eq!(c.admins.len(), 3);
    // the removed admin can no longer act, the new one can
    assert_eq!(
        s.client
            .try_propose(&s.admins[2], &newcomer, &1, &memo(&s.env, 1)),
        Err(Ok(Error::NotAdmin))
    );
    s.client
        .propose(&newcomer, &Address::generate(&s.env), &1, &memo(&s.env, 1));
    // once only
    assert_eq!(
        s.client.try_execute(&s.admins[0], &id),
        Err(Ok(Error::NotApproved))
    );
}

#[test]
fn replacement_is_validated_when_proposed_and_again_when_executed() {
    let s = setup(3, 2);
    let stranger = Address::generate(&s.env);
    let newcomer = Address::generate(&s.env);
    // the old one must be an admin; the new one must not be
    assert_eq!(
        s.client
            .try_propose_replace(&s.admins[0], &stranger, &newcomer),
        Err(Ok(Error::InvalidTeamChange))
    );
    assert_eq!(
        s.client
            .try_propose_replace(&s.admins[0], &s.admins[1], &s.admins[2]),
        Err(Ok(Error::AlreadyMember))
    );
    assert_eq!(
        s.client
            .try_propose_replace(&s.admins[0], &s.admins[1], &s.admins[1]),
        Err(Ok(Error::AlreadyMember))
    );
    // two proposals to bring the same newcomer: the second one fails to execute (it would be a duplicate seat)
    let a = s
        .client
        .propose_replace(&s.admins[0], &s.admins[1], &newcomer);
    let b = s
        .client
        .propose_replace(&s.admins[0], &s.admins[2], &newcomer);
    approve_all(&s, a, &[0, 1]);
    approve_all(&s, b, &[0, 1]);
    s.client.execute(&s.admins[0], &a);
    assert_eq!(
        s.client.try_execute(&s.admins[0], &b),
        Err(Ok(Error::InvalidTeamChange))
    );
    assert_eq!(s.client.get_config().admins.len(), 3);
}

#[test]
fn replacing_the_owner_moves_the_ownership_to_the_new_admin() {
    let s = setup(3, 2);
    let newcomer = Address::generate(&s.env);
    let id = s
        .client
        .propose_replace(&s.admins[1], &s.admins[0], &newcomer);
    approve_all(&s, id, &[1, 2]);
    s.client.execute(&s.admins[1], &id);
    assert_eq!(s.client.get_config().owner, newcomer);
}

#[test]
fn a_replacement_works_while_one_admin_is_lost_and_the_threshold_is_still_reachable() {
    // admin 2 lost the key: admins 0 and 1 (2 of 3) replace them and the treasury keeps paying
    let s = setup(3, 2);
    let newcomer = Address::generate(&s.env);
    let id = s
        .client
        .propose_replace(&s.admins[0], &s.admins[2], &newcomer);
    approve_all(&s, id, &[0, 1]);
    s.client.execute(&s.admins[1], &id);
    let to = Address::generate(&s.env);
    let pid = s.client.propose(&s.admins[0], &to, &100, &memo(&s.env, 9));
    s.client.approve(&s.admins[0], &pid);
    s.client.approve(&newcomer, &pid);
    s.client.execute(&s.admins[0], &pid);
    assert_eq!(balance(&s, &to), 100);
}

#[cfg(feature = "v3")]
#[test]
fn v3_refuses_a_replacement_while_the_team_is_incomplete_and_allows_it_when_it_is_full() {
    // 2 admins of the declared 3: payments and replacements are both refused; the seat is filled with add_member instead
    let s = setup(2, 1);
    let newcomer = Address::generate(&s.env);
    assert_eq!(
        s.client
            .try_propose_replace(&s.admins[0], &s.admins[1], &newcomer),
        Err(Ok(Error::TeamNotReady))
    );
    assert_eq!(s.client.proposal_count(), 0);
    s.client.add_member(&s.admins[0], &s.admins[2], &Some(2));
    // full team (3 of 3 declared): the replacement opens
    let id = s
        .client
        .propose_replace(&s.admins[0], &s.admins[1], &newcomer);
    assert_eq!(s.client.get_proposal(&id).kind, REPLACE);
    // a stuck setup (every seat filled, threshold still low) may also rotate: the rule is about the number of admins
    let s2 = setup(3, 1);
    assert!(s2
        .client
        .try_propose_replace(&s2.admins[0], &s2.admins[1], &Address::generate(&s2.env))
        .is_ok());
}

#[cfg(not(feature = "v3"))]
#[test]
fn a_payment_still_needs_a_ready_team_but_a_replacement_does_not() {
    // 2 admins of the declared 3: payments are refused, rotation is not
    let s = setup(2, 2);
    assert_eq!(
        s.client.try_propose(
            &s.admins[0],
            &Address::generate(&s.env),
            &1,
            &memo(&s.env, 1)
        ),
        Err(Ok(Error::TeamNotReady))
    );
    let newcomer = Address::generate(&s.env);
    let id = s
        .client
        .propose_replace(&s.admins[0], &s.admins[1], &newcomer);
    approve_all(&s, id, &[0, 1]);
    s.client.execute(&s.admins[0], &id);
    assert!(s.client.get_config().admins.contains(&newcomer));
}

#[test]
fn an_upgrade_is_a_proposal_with_the_same_approvals() {
    let s = setup(3, 2);
    let hash = BytesN::from_array(&s.env, &[5u8; 32]);
    assert_eq!(
        s.client
            .try_propose_upgrade(&Address::generate(&s.env), &hash),
        Err(Ok(Error::NotAdmin))
    );
    let id = s.client.propose_upgrade(&s.admins[0], &hash);
    let p = s.client.get_proposal(&id);
    assert_eq!((p.kind, p.memo.clone()), (UPGRADE, hash));
    assert_eq!(
        s.client.try_execute(&s.admins[0], &id),
        Err(Ok(Error::NotApproved))
    );
    s.client.approve(&s.admins[0], &id);
    assert_eq!(
        s.client.try_execute(&s.admins[0], &id),
        Err(Ok(Error::NotApproved))
    );
    s.client.approve(&s.admins[1], &id);
    assert_eq!(s.client.get_proposal(&id).status, APPROVED);
    // the code of an upload that does not exist cannot be installed (the host refuses it): nothing is applied
    assert!(s.client.try_execute(&s.admins[0], &id).is_err());
}

#[test]
fn emergency_recovery_waits_seven_days_and_only_the_owner_can_run_it() {
    let s = setup(3, 2);
    let team: std::vec::Vec<Address> = (0..3).map(|_| Address::generate(&s.env)).collect();
    let named = vec![&s.env, team[0].clone(), team[1].clone(), team[2].clone()];
    // not the owner
    assert_eq!(
        s.client.try_start_recovery(&s.admins[1], &named, &2),
        Err(Ok(Error::NotOwner))
    );
    // the team must have the declared shape
    let two = vec![&s.env, team[0].clone(), team[1].clone()];
    assert_eq!(
        s.client.try_start_recovery(&s.admins[0], &two, &2),
        Err(Ok(Error::InvalidRecovery))
    );
    assert_eq!(
        s.client.try_start_recovery(&s.admins[0], &named, &1),
        Err(Ok(Error::InvalidRecovery))
    );
    let dup = vec![&s.env, team[0].clone(), team[0].clone(), team[1].clone()];
    assert_eq!(
        s.client.try_start_recovery(&s.admins[0], &dup, &2),
        Err(Ok(Error::InvalidRecovery))
    );
    assert_eq!(
        s.client.try_finish_recovery(&s.admins[0]),
        Err(Ok(Error::NoRecovery))
    );

    let t0 = s.env.ledger().timestamp();
    s.client.start_recovery(&s.admins[0], &named, &2);
    assert_eq!(
        s.client.get_recovery().unwrap().ready_at,
        t0 + RECOVERY_DELAY_SECS
    );
    assert_eq!(
        s.client.try_start_recovery(&s.admins[0], &named, &2),
        Err(Ok(Error::RecoveryPending))
    );
    // too early, even one second before
    assert_eq!(
        s.client.try_finish_recovery(&s.admins[0]),
        Err(Ok(Error::TooEarly))
    );
    advance(&s, RECOVERY_DELAY_SECS - 1);
    assert_eq!(
        s.client.try_finish_recovery(&s.admins[0]),
        Err(Ok(Error::TooEarly))
    );
    advance(&s, 1);
    // nobody else can finish it
    assert_eq!(
        s.client.try_finish_recovery(&s.admins[1]),
        Err(Ok(Error::NotOwner))
    );
    s.client.finish_recovery(&s.admins[0]);
    let c = s.client.get_config();
    assert_eq!(c.threshold, 2);
    assert_eq!(c.epoch, 1);
    assert!(c.admins.contains(&team[0]) && c.admins.contains(&team[2]));
    assert!(!c.admins.contains(&s.admins[1]));
    assert!(s.client.get_recovery().is_none());
    // the new team pays
    let to = Address::generate(&s.env);
    let id = s.client.propose(&team[0], &to, &50, &memo(&s.env, 3));
    s.client.approve(&team[0], &id);
    s.client.approve(&team[1], &id);
    s.client.execute(&team[2], &id);
    assert_eq!(balance(&s, &to), 50);
}

#[test]
fn any_current_admin_cancels_a_recovery() {
    let s = setup(3, 2);
    let team: std::vec::Vec<Address> = (0..3).map(|_| Address::generate(&s.env)).collect();
    let named = vec![&s.env, team[0].clone(), team[1].clone(), team[2].clone()];
    assert_eq!(
        s.client.try_cancel_recovery(&s.admins[1]),
        Err(Ok(Error::NoRecovery))
    );
    s.client.start_recovery(&s.admins[0], &named, &2);
    assert_eq!(
        s.client.try_cancel_recovery(&Address::generate(&s.env)),
        Err(Ok(Error::NotAdmin))
    );
    s.client.cancel_recovery(&s.admins[2]);
    assert!(s.client.get_recovery().is_none());
    advance(&s, RECOVERY_DELAY_SECS + 1);
    assert_eq!(
        s.client.try_finish_recovery(&s.admins[0]),
        Err(Ok(Error::NoRecovery))
    );
    // the owner can try again afterwards
    s.client.start_recovery(&s.admins[0], &named, &2);
}

#[test]
fn proposals_opened_before_a_recovery_are_stale() {
    let s = setup(3, 2);
    let to = Address::generate(&s.env);
    let old = s.client.propose(&s.admins[1], &to, &200, &memo(&s.env, 4));
    s.client.approve(&s.admins[1], &old);
    let team: std::vec::Vec<Address> = (0..3).map(|_| Address::generate(&s.env)).collect();
    let named = vec![&s.env, team[0].clone(), team[1].clone(), team[2].clone()];
    s.client.start_recovery(&s.admins[0], &named, &2);
    advance(&s, RECOVERY_DELAY_SECS);
    s.client.finish_recovery(&s.admins[0]);
    // the old admins' vote does not count any more, and the proposal cannot move money
    assert_eq!(s.client.try_approve(&team[0], &old), Err(Ok(Error::Stale)));
    assert_eq!(s.client.try_reject(&team[0], &old), Err(Ok(Error::Stale)));
    assert_eq!(s.client.try_execute(&team[0], &old), Err(Ok(Error::Stale)));
    assert_eq!(balance(&s, &to), 0);
}

#[test]
fn recovery_owner_follows_a_replaced_owner() {
    let s = setup(3, 2);
    let newcomer = Address::generate(&s.env);
    let id = s
        .client
        .propose_replace(&s.admins[1], &s.admins[0], &newcomer);
    approve_all(&s, id, &[1, 2]);
    s.client.execute(&s.admins[1], &id);
    let named = vec![
        &s.env,
        Address::generate(&s.env),
        Address::generate(&s.env),
        Address::generate(&s.env),
    ];
    // the former owner lost the seat and the right
    assert_eq!(
        s.client.try_start_recovery(&s.admins[0], &named, &2),
        Err(Ok(Error::NotOwner))
    );
    s.client.start_recovery(&newcomer, &named, &2);
}

// ---------------------------------------------------------------- __check_auth: exact fund_escrow, one use, invalidated by rotation
use soroban_sdk::auth::{Context, ContractContext};
use soroban_sdk::testutils::{AuthorizedFunction, AuthorizedInvocation};
use soroban_sdk::{contract, contractimpl, contracttype, IntoVal, Symbol};

#[contracttype]
#[derive(Clone)]
struct ProbeTrustline {
    pub address: Address,
}
#[contracttype]
#[derive(Clone)]
struct ProbeEscrow {
    pub trustline: ProbeTrustline,
}
#[contract]
struct ProbeEscrowContract;
#[contractimpl]
impl ProbeEscrowContract {
    pub fn fund_escrow(env: Env, signer: Address, expected: ProbeEscrow, amount: i128) {
        signer.require_auth();
        token::Client::new(&env, &expected.trustline.address).transfer(
            &signer,
            &env.current_contract_address(),
            &amount,
        );
    }
}

fn contexts_from(env: &Env, root: &AuthorizedInvocation) -> Vec<Context> {
    let mut out = Vec::new(env);
    fn walk(env: &Env, inv: &AuthorizedInvocation, out: &mut Vec<Context>) {
        match &inv.function {
            AuthorizedFunction::Contract((contract, fn_name, args)) => {
                out.push_back(Context::Contract(ContractContext {
                    contract: contract.clone(),
                    fn_name: fn_name.clone(),
                    args: args.clone(),
                }));
            }
            _ => panic!("only contract calls are authorized"),
        }
        for sub in inv.sub_invocations.iter() {
            walk(env, sub, out);
        }
    }
    walk(env, root, &mut out);
    out
}

fn open_auth(s: &Setup, escrow: &Address, amount: i128, expiration: u32) -> u64 {
    s.client
        .propose_auth(&s.admins[0], escrow, &s.asset, &amount, &expiration)
}

fn approve_auth_both(s: &Setup, id: u64) {
    s.client.approve_auth(&s.admins[0], &id);
    s.client.approve_auth(&s.admins[1], &id);
}

fn recorded_fund(s: &Setup, amount: i128) -> (Address, Vec<Context>) {
    let escrow = s.env.register(ProbeEscrowContract, ());
    let expected = ProbeEscrow {
        trustline: ProbeTrustline {
            address: s.asset.clone(),
        },
    };
    ProbeEscrowContractClient::new(&s.env, &escrow).fund_escrow(
        &s.client.address,
        &expected,
        &amount,
    );
    let auths = s.env.auths();
    let treasury_auth = auths
        .iter()
        .find(|(addr, _)| addr == &s.client.address)
        .expect("treasury auth");
    assert_eq!(treasury_auth.1.sub_invocations.len(), 1);
    (escrow, contexts_from(&s.env, &treasury_auth.1))
}

fn check_auth(
    s: &Setup,
    id: u64,
    contexts: &Vec<Context>,
) -> Result<(), Result<Error, soroban_sdk::InvokeError>> {
    s.env.try_invoke_contract_check_auth(
        &s.client.address,
        &BytesN::from_array(&s.env, &[9; 32]),
        id.into_val(&s.env),
        contexts,
    )
}

#[test]
fn two_of_three_authorizes_the_exact_fund_once() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 300);
    assert_eq!(token::Client::new(&s.env, &s.asset).balance(&escrow), 300);
    assert_eq!(contexts.len(), 2);
    let id = open_auth(&s, &escrow, 300, 1_000);
    approve_auth_both(&s, id);
    check_auth(&s, id, &contexts).expect("the recorded fund and transfer are authorized");
    assert_eq!(s.client.get_auth_proposal(&id).status, CONSUMED);
}

#[test]
fn a_different_amount_is_rejected() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 300);
    let id = open_auth(&s, &escrow, 299, 1_000);
    approve_auth_both(&s, id);
    assert_eq!(
        check_auth(&s, id, &contexts).unwrap_err().unwrap(),
        Error::AuthMismatch
    );
    assert_eq!(s.client.get_auth_proposal(&id).status, APPROVED);
}

#[test]
fn a_different_destination_or_escrow_is_rejected() {
    let s = setup(3, 2);
    let (_escrow, contexts) = recorded_fund(&s, 300);
    let id = open_auth(&s, &Address::generate(&s.env), 300, 1_000);
    approve_auth_both(&s, id);
    assert_eq!(
        check_auth(&s, id, &contexts).unwrap_err().unwrap(),
        Error::AuthMismatch
    );
}

#[test]
fn a_different_token_or_function_is_rejected() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 300);
    let id = open_auth(&s, &escrow, 300, 1_000);
    approve_auth_both(&s, id);
    let other = Address::generate(&s.env);
    let mut wrong_token = Vec::new(&s.env);
    for i in 0..contexts.len() {
        let Context::Contract(c) = contexts.get(i).unwrap() else {
            panic!("contract context")
        };
        let contract = if i == 1 {
            other.clone()
        } else {
            c.contract.clone()
        };
        wrong_token.push_back(Context::Contract(ContractContext {
            contract,
            fn_name: c.fn_name.clone(),
            args: c.args.clone(),
        }));
    }
    assert_eq!(
        check_auth(&s, id, &wrong_token).unwrap_err().unwrap(),
        Error::AuthMismatch
    );
    let mut wrong_fn = Vec::new(&s.env);
    for i in 0..contexts.len() {
        let Context::Contract(c) = contexts.get(i).unwrap() else {
            panic!("contract context")
        };
        let fn_name = if i == 0 {
            Symbol::new(&s.env, "release_funds")
        } else {
            c.fn_name.clone()
        };
        wrong_fn.push_back(Context::Contract(ContractContext {
            contract: c.contract.clone(),
            fn_name,
            args: c.args.clone(),
        }));
    }
    assert_eq!(
        check_auth(&s, id, &wrong_fn).unwrap_err().unwrap(),
        Error::AuthMismatch
    );
    let mut extra = contexts.clone();
    extra.push_back(contexts.get(1).unwrap());
    assert_eq!(
        check_auth(&s, id, &extra).unwrap_err().unwrap(),
        Error::AuthMismatch
    );
    assert_eq!(s.client.get_auth_proposal(&id).status, APPROVED);
}

#[test]
fn the_same_approval_cannot_be_replayed() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 100);
    let id = open_auth(&s, &escrow, 100, 1_000);
    approve_auth_both(&s, id);
    check_auth(&s, id, &contexts).unwrap();
    assert_eq!(
        check_auth(&s, id, &contexts).unwrap_err().unwrap(),
        Error::Consumed
    );
}

#[test]
fn fewer_than_two_approvals_cannot_authorize() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 100);
    let id = open_auth(&s, &escrow, 100, 1_000);
    s.client.approve_auth(&s.admins[0], &id);
    assert_eq!(
        check_auth(&s, id, &contexts).unwrap_err().unwrap(),
        Error::NotApproved
    );
    let lone = setup(1, 1);
    assert_eq!(
        lone.client.try_propose_auth(
            &lone.admins[0],
            &Address::generate(&lone.env),
            &lone.asset,
            &100,
            &1_000
        ),
        Err(Ok(Error::TeamNotReady))
    );
}

#[test]
fn an_expired_approval_cannot_authorize() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 100);
    let id = open_auth(&s, &escrow, 100, 50);
    approve_auth_both(&s, id);
    s.env.ledger().set_sequence_number(50);
    assert_eq!(
        check_auth(&s, id, &contexts).unwrap_err().unwrap(),
        Error::Expired
    );
    assert_eq!(s.client.get_auth_proposal(&id).status, APPROVED);
}

#[test]
fn owner_or_emergency_key_cannot_authorize() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 100);
    let id = open_auth(&s, &escrow, 100, 1_000);
    // The owner is the first admin. One vote from that seat is not an authorization, and there is no other key.
    s.client.approve_auth(&s.admins[0], &id);
    assert_eq!(
        check_auth(&s, id, &contexts).unwrap_err().unwrap(),
        Error::NotApproved
    );
    assert_eq!(
        check_auth(&s, 0, &contexts).unwrap_err().unwrap(),
        Error::NoSuchProposal
    );
    // Starting a recovery does not authorize the fund either.
    let team: std::vec::Vec<Address> = (0..3).map(|_| Address::generate(&s.env)).collect();
    let named = vec![&s.env, team[0].clone(), team[1].clone(), team[2].clone()];
    s.client.start_recovery(&s.admins[0], &named, &2);
    assert_eq!(
        check_auth(&s, id, &contexts).unwrap_err().unwrap(),
        Error::NotApproved
    );
}

#[test]
fn an_auth_approved_by_a_rotated_out_admin_cannot_be_used() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 100);
    let id = open_auth(&s, &escrow, 100, 1_000);
    approve_auth_both(&s, id); // admins 0 and 1
    let newcomer = Address::generate(&s.env);
    let rid = s
        .client
        .propose_replace(&s.admins[2], &s.admins[1], &newcomer);
    approve_all(&s, rid, &[0, 2]);
    s.client.execute(&s.admins[0], &rid);
    assert!(!s.client.get_config().admins.contains(&s.admins[1]));
    assert_eq!(
        check_auth(&s, id, &contexts).unwrap_err().unwrap(),
        Error::Stale
    );
    assert_eq!(s.client.get_auth_proposal(&id).status, APPROVED);
}

#[test]
fn replacing_an_admin_who_did_not_approve_leaves_the_fund_usable() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 80);
    let id = open_auth(&s, &escrow, 80, 1_000);
    approve_auth_both(&s, id); // admins 0 and 1; admin 2 did not vote
    let newcomer = Address::generate(&s.env);
    let rid = s
        .client
        .propose_replace(&s.admins[0], &s.admins[2], &newcomer);
    approve_all(&s, rid, &[0, 1]);
    s.client.execute(&s.admins[0], &rid);
    check_auth(&s, id, &contexts).unwrap();
    assert_eq!(s.client.get_auth_proposal(&id).status, CONSUMED);
}

#[test]
fn a_recovery_makes_an_approved_fund_stale() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 40);
    let id = open_auth(&s, &escrow, 40, 1_000);
    approve_auth_both(&s, id);
    let team: std::vec::Vec<Address> = (0..3).map(|_| Address::generate(&s.env)).collect();
    let named = vec![&s.env, team[0].clone(), team[1].clone(), team[2].clone()];
    s.client.start_recovery(&s.admins[0], &named, &2);
    advance(&s, RECOVERY_DELAY_SECS);
    s.client.finish_recovery(&s.admins[0]);
    assert_eq!(
        check_auth(&s, id, &contexts).unwrap_err().unwrap(),
        Error::Stale
    );
    assert_eq!(s.client.get_auth_proposal(&id).status, APPROVED);
}
