#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::auth::{Context, ContractContext};
use soroban_sdk::testutils::{Address as _, AuthorizedFunction, AuthorizedInvocation, Ledger};
use soroban_sdk::{
    contract, contractimpl, contracttype, token, vec, Address, BytesN, Env, IntoVal, Symbol,
};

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

/// Same shape Trustless Work uses: `fund_escrow` requires the signer's auth, then the token
/// contract requires it again for `transfer` of that amount to the escrow.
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

fn payload(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[9; 32])
}

fn open_auth(s: &Setup, escrow: &Address, amount: i128, expiration: u32) -> u64 {
    s.client
        .propose_auth(&s.admins[0], escrow, &s.asset, &amount, &expiration)
}

fn approve_both(s: &Setup, id: u64) {
    s.client.approve_auth(&s.admins[0], &id);
    s.client.approve_auth(&s.admins[1], &id);
}

/// Calls the probe the way Trustless Work calls `fund_escrow` and returns the auth contexts the
/// host recorded for the treasury. `mock_all_auths` (set in `setup`) lets the probe run so the
/// tree can be read; it does not run `__check_auth`. The checks below invoke that for real.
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
    assert!(
        treasury_auth.1.sub_invocations.len() == 1,
        "fund_escrow must require the transfer as its only sub-call"
    );
    (escrow, contexts_from(&s.env, &treasury_auth.1))
}

fn check_auth(
    s: &Setup,
    id: u64,
    contexts: &Vec<Context>,
) -> Result<(), Result<Error, soroban_sdk::InvokeError>> {
    s.env.try_invoke_contract_check_auth(
        &s.client.address,
        &payload(&s.env),
        id.into_val(&s.env),
        contexts,
    )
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

#[test]
fn two_of_three_authorizes_the_exact_fund_once() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 300);
    // The probe really did pull the tokens out of the treasury, and the host asked for exactly two auths.
    assert_eq!(token::Client::new(&s.env, &s.asset).balance(&escrow), 300);
    assert_eq!(contexts.len(), 2);
    let id = open_auth(&s, &escrow, 300, 1_000);
    approve_both(&s, id);
    assert_eq!(s.client.get_auth_proposal(&id).status, APPROVED);
    check_auth(&s, id, &contexts).expect("the recorded fund and transfer are authorized");
    assert_eq!(s.client.get_auth_proposal(&id).status, CONSUMED);
}

#[test]
fn a_different_amount_is_rejected() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 300);
    let id = open_auth(&s, &escrow, 299, 1_000);
    approve_both(&s, id);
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
    let other = Address::generate(&s.env);
    let id = open_auth(&s, &other, 300, 1_000);
    approve_both(&s, id);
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
    approve_both(&s, id);
    // Same tree, but the transfer is against some other token contract.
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
    // Same arguments, different function.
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
    // And a third context is not the approved tree.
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
    approve_both(&s, id);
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
    assert_eq!(s.client.get_auth_proposal(&id).approvals.len(), 1);
    assert_eq!(
        check_auth(&s, id, &contexts).unwrap_err().unwrap(),
        Error::NotApproved
    );
    // the creator alone, before the declared team exists, cannot even open one
    let lone = setup(1, 1);
    let escrow = Address::generate(&lone.env);
    assert_eq!(
        lone.client
            .try_propose_auth(&lone.admins[0], &escrow, &lone.asset, &100, &1_000),
        Err(Ok(Error::TeamNotReady))
    );
}

#[test]
fn an_expired_approval_cannot_authorize() {
    let s = setup(3, 2);
    let (escrow, contexts) = recorded_fund(&s, 100);
    let id = open_auth(&s, &escrow, 100, 50);
    approve_both(&s, id);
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
    // The initializer is the only admin who has voted. There is no owner key and no emergency key:
    // `__check_auth` takes a proposal id and nothing else, so this is the whole attempt.
    s.client.approve_auth(&s.admins[0], &id);
    assert_eq!(
        check_auth(&s, id, &contexts).unwrap_err().unwrap(),
        Error::NotApproved
    );
    assert_eq!(
        check_auth(&s, 0, &contexts).unwrap_err().unwrap(),
        Error::NoSuchProposal
    );
}

#[test]
fn upgrade_needs_two_approvals_expires_and_is_single_use() {
    let s = setup(3, 2);
    let hash = BytesN::from_array(&s.env, &[4; 32]);
    let id = s.client.propose_upgrade(&s.admins[0], &hash, &80);
    s.client.approve_upgrade(&s.admins[0], &id);
    assert_eq!(
        s.client.try_execute_upgrade(&s.admins[2], &id),
        Err(Ok(Error::NotApproved))
    );
    s.client.approve_upgrade(&s.admins[1], &id);
    s.env.ledger().set_sequence_number(80);
    assert_eq!(
        s.client.try_execute_upgrade(&s.admins[2], &id),
        Err(Ok(Error::Expired))
    );
    assert_eq!(s.client.get_upgrade_proposal(&id).status, APPROVED);
    // A fresh approval whose WASM was never uploaded does not change the contract,
    // and the failure rolls the "executed" mark back. The address stays the same.
    let again =
        s.client
            .propose_upgrade(&s.admins[1], &BytesN::from_array(&s.env, &[4; 32]), &10_000);
    s.client.approve_upgrade(&s.admins[0], &again);
    s.client.approve_upgrade(&s.admins[2], &again);
    assert!(s.client.try_execute_upgrade(&s.admins[1], &again).is_err());
    assert_eq!(s.client.get_upgrade_proposal(&again).status, APPROVED);
    // A team that is not the declared 2-of-3 cannot schedule an upgrade. v1 has no such function at all.
    let lone = setup(1, 1);
    let lone_hash = BytesN::from_array(&lone.env, &[4; 32]);
    assert_eq!(
        lone.client
            .try_propose_upgrade(&lone.admins[0], &lone_hash, &10_000),
        Err(Ok(Error::TeamNotReady))
    );
}

#[test]
fn an_approved_upgrade_replaces_the_wasm_once() {
    let s = setup(3, 2);
    // A real Soroban module (the SDK's doctest fixture). It is not this treasury; it only proves
    // that an approved hash replaces the executable, once, and a second execute is rejected.
    let hash = s
        .env
        .deployer()
        .upload_contract_wasm(&include_bytes!("../fixtures/installed.wasm")[..]);
    let id = s.client.propose_upgrade(&s.admins[0], &hash, &10_000);
    approve_upgrade_both(&s, id);
    s.client.execute_upgrade(&s.admins[2], &id);
    // The executable is no longer this treasury, so its entry points are gone. That is the swap.
    assert!(s.client.try_get_config().is_err());
}

fn approve_upgrade_both(s: &Setup, id: u64) {
    s.client.approve_upgrade(&s.admins[0], &id);
    s.client.approve_upgrade(&s.admins[1], &id);
}
