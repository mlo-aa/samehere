#![no_std]
//! samehere treasury: a shared account for a community, on Stellar testnet.
//!
//! * `admins` approve payments; no single admin can move money (`threshold` approvals are needed).
//! * The organization DECLARES a team (for example 2 of 3). The contract itself refuses to propose or execute a payment until the
//!   chain state matches the declaration (members >= declared members and threshold >= declared threshold).
//! * The treasury address is this contract's address. Deposits arrive as a Stellar Asset Contract (SAC) `transfer` to it.
//! * `execute` pays the recipient through the asset's SAC and publishes an `executed` event with the receipt fingerprint (memo).
//! * v2 also implements `__check_auth`. A separate 2-of-3 proposal can authorize one exact Trustless Work `fund_escrow`
//!   (the escrow call and the SAC `transfer` inside it) and nothing else. There is no owner and no emergency key.
//! * `propose_upgrade` (same 2-of-3) swaps this contract's WASM in place. Treasuries deployed from the previous WASM (v1)
//!   do not have that function and cannot be upgraded.
use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, BytesN, Env,
    Map, Symbol, TryIntoVal, Val, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidConfig = 3,
    NotAdmin = 4,
    TeamNotReady = 5,
    InvalidAmount = 6,
    NoSuchProposal = 7,
    NotActive = 8,
    AlreadyVoted = 9,
    NotApproved = 10,
    NotBootstrap = 11,
    AlreadyMember = 12,
    NoFreeSeat = 13,
    InvalidTeamChange = 14,
    /// An auth context is not the one the proposal approved.
    AuthMismatch = 15,
    /// The proposal's ledger deadline has passed.
    Expired = 16,
    /// This approval was already used.
    Consumed = 17,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Config,
    Count,
    Proposal(u64),
    AuthCount,
    Auth(u64),
    UpgradeCount,
    Upgrade(u64),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admins: Vec<Address>,
    pub threshold: u32,
    pub asset: Address,
    pub declared_threshold: u32,
    pub declared_members: u32,
}

/// 0 = active, 1 = approved, 2 = executed, 3 = rejected
pub const ACTIVE: u32 = 0;
pub const APPROVED: u32 = 1;
pub const EXECUTED: u32 = 2;
pub const REJECTED: u32 = 3;
/// An auth approval that `__check_auth` already consumed. Payment proposals never use this.
pub const CONSUMED: u32 = 4;

/// One invocation the treasury is allowed to authorize. `counterparty` is the escrow:
/// the contract `fund_escrow` is called on, and the address the SAC `transfer` pays.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AuthCall {
    pub contract: Address,
    pub fn_name: Symbol,
    pub amount: i128,
    pub counterparty: Address,
    pub token: Address,
}

/// A 2-of-3 approval of an exact auth tree, valid until `expiration` (a ledger sequence).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AuthProposal {
    pub calls: Vec<AuthCall>,
    pub expiration: u32,
    pub approvals: Vec<Address>,
    pub rejections: Vec<Address>,
    pub status: u32,
}

/// A 2-of-3 approval to replace this contract's WASM. The address stays the same.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct UpgradeProposal {
    pub wasm_hash: BytesN<32>,
    pub expiration: u32,
    pub approvals: Vec<Address>,
    pub rejections: Vec<Address>,
    pub status: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Proposal {
    pub to: Address,
    pub amount: i128,
    pub memo: BytesN<32>,
    pub approvals: Vec<Address>,
    pub rejections: Vec<Address>,
    pub status: u32,
}

fn config(env: &Env) -> Result<Config, Error> {
    env.storage()
        .instance()
        .get(&Key::Config)
        .ok_or(Error::NotInitialized)
}

fn save(env: &Env, c: &Config) {
    env.storage().instance().set(&Key::Config, c);
}

fn require_admin(c: &Config, who: &Address) -> Result<(), Error> {
    who.require_auth();
    if c.admins.contains(who) {
        Ok(())
    } else {
        Err(Error::NotAdmin)
    }
}

fn ready(c: &Config) -> bool {
    c.admins.len() >= c.declared_members && c.threshold >= c.declared_threshold
}

fn proposal(env: &Env, id: u64) -> Result<Proposal, Error> {
    env.storage()
        .persistent()
        .get(&Key::Proposal(id))
        .ok_or(Error::NoSuchProposal)
}

fn next_id(env: &Env, key: &Key) -> u64 {
    let id: u64 = env.storage().instance().get(key).unwrap_or(0) + 1;
    env.storage().instance().set(key, &id);
    id
}

fn auth_proposal(env: &Env, id: u64) -> Result<AuthProposal, Error> {
    env.storage()
        .persistent()
        .get(&Key::Auth(id))
        .ok_or(Error::NoSuchProposal)
}

fn upgrade_proposal(env: &Env, id: u64) -> Result<UpgradeProposal, Error> {
    env.storage()
        .persistent()
        .get(&Key::Upgrade(id))
        .ok_or(Error::NoSuchProposal)
}

fn fund_symbol(env: &Env) -> Symbol {
    Symbol::new(env, "fund_escrow")
}

fn transfer_symbol(env: &Env) -> Symbol {
    Symbol::new(env, "transfer")
}

fn trustline_symbol(env: &Env) -> Symbol {
    Symbol::new(env, "trustline")
}

fn address_symbol(env: &Env) -> Symbol {
    Symbol::new(env, "address")
}

/// `fund_escrow(signer, expected_escrow, amount)` carries the token inside `expected_escrow.trustline.address`.
fn token_in_escrow_arg(env: &Env, val: &Val) -> Option<Address> {
    let obj: Map<Symbol, Val> = val.try_into_val(env).ok()?;
    let trustline: Val = obj.get(trustline_symbol(env))?;
    let inner: Map<Symbol, Val> = trustline.try_into_val(env).ok()?;
    let addr: Val = inner.get(address_symbol(env))?;
    addr.try_into_val(env).ok()
}

fn address_arg(env: &Env, args: &Vec<Val>, i: u32) -> Option<Address> {
    args.get(i).and_then(|v| v.try_into_val(env).ok())
}

fn amount_arg(env: &Env, args: &Vec<Val>, i: u32) -> Option<i128> {
    args.get(i).and_then(|v| v.try_into_val(env).ok())
}

/// The context matches this call exactly: same contract, same function, and the canonical arguments.
/// Anything else — another function, another argument, a different shape — is a mismatch.
fn call_matches(env: &Env, treasury: &Address, call: &AuthCall, ctx: &Context) -> bool {
    let Context::Contract(c) = ctx else {
        return false;
    };
    if c.contract != call.contract || c.fn_name != call.fn_name || c.args.len() != 3 {
        return false;
    }
    if call.fn_name == fund_symbol(env) {
        // fund_escrow(signer, expected_escrow, amount) on the escrow contract itself.
        return call.contract == call.counterparty
            && address_arg(env, &c.args, 0).as_ref() == Some(treasury)
            && amount_arg(env, &c.args, 2) == Some(call.amount)
            && c.args
                .get(1)
                .and_then(|v| token_in_escrow_arg(env, &v))
                .as_ref()
                == Some(&call.token);
    }
    if call.fn_name == transfer_symbol(env) {
        // transfer(from, to, amount) on the token contract. `to` is the escrow.
        return call.contract == call.token
            && address_arg(env, &c.args, 0).as_ref() == Some(treasury)
            && address_arg(env, &c.args, 1).as_ref() == Some(&call.counterparty)
            && amount_arg(env, &c.args, 2) == Some(call.amount);
    }
    false
}

#[contract]
pub struct Treasury;

#[contractimpl]
impl Treasury {
    /// Creates the treasury. A team can start with a single admin and threshold 1 and grow later (`add_member`), while the
    /// declared team (for example 2 of 3) says what it must become before any payment can be proposed.
    pub fn initialize(
        env: Env,
        admins: Vec<Address>,
        threshold: u32,
        asset: Address,
        declared_threshold: u32,
        declared_members: u32,
    ) -> Result<(), Error> {
        if env.storage().instance().has(&Key::Config) {
            return Err(Error::AlreadyInitialized);
        }
        let n = admins.len();
        if n == 0
            || threshold == 0
            || threshold > n
            || declared_threshold == 0
            || declared_members < declared_threshold
            || n > declared_members
        {
            return Err(Error::InvalidConfig);
        }
        // no duplicates
        for i in 0..n {
            for j in (i + 1)..n {
                if admins.get(i).unwrap() == admins.get(j).unwrap() {
                    return Err(Error::InvalidConfig);
                }
            }
        }
        // only the creator (the first admin) signs: the others are named, and become active admins by existing in the list;
        // naming someone only affects this treasury, which belongs to its creator
        admins.get(0).unwrap().require_auth();
        save(
            &env,
            &Config {
                admins,
                threshold,
                asset,
                declared_threshold,
                declared_members,
            },
        );
        env.storage().instance().set(&Key::Count, &0u64);
        Ok(())
    }

    /// Team bootstrap, only while the threshold is 1 (a lone admin can decide alone). Same rules as the app's chain port:
    /// no seat beyond the declared team, and the LAST seat comes in together with the declared threshold.
    pub fn add_member(
        env: Env,
        caller: Address,
        member: Address,
        new_threshold: Option<u32>,
    ) -> Result<(), Error> {
        let mut c = config(&env)?;
        require_admin(&c, &caller)?;
        if c.threshold != 1 {
            return Err(Error::NotBootstrap);
        }
        if c.admins.contains(&member) {
            return Err(Error::AlreadyMember);
        }
        let after = c.admins.len() + 1;
        if after > c.declared_members {
            return Err(Error::NoFreeSeat);
        }
        let threshold = new_threshold.unwrap_or(c.threshold);
        if threshold == 0 || threshold > after {
            return Err(Error::InvalidTeamChange);
        }
        if after == c.declared_members && threshold != c.declared_threshold {
            return Err(Error::InvalidTeamChange);
        }
        c.admins.push_back(member);
        c.threshold = threshold;
        save(&env, &c);
        Ok(())
    }

    /// Finishes a stuck setup: every seat is filled but the threshold is still below the declared one. Threshold-only change.
    pub fn set_threshold(env: Env, caller: Address, new_threshold: u32) -> Result<(), Error> {
        let mut c = config(&env)?;
        require_admin(&c, &caller)?;
        if c.threshold != 1 {
            return Err(Error::NotBootstrap);
        }
        if c.admins.len() != c.declared_members
            || c.threshold >= c.declared_threshold
            || new_threshold != c.declared_threshold
        {
            return Err(Error::InvalidTeamChange);
        }
        c.threshold = new_threshold;
        save(&env, &c);
        Ok(())
    }

    /// Opens a payment proposal. `memo` is the SHA-256 of the receipt. Refused until the declared team is in place.
    pub fn propose(
        env: Env,
        creator: Address,
        to: Address,
        amount: i128,
        memo: BytesN<32>,
    ) -> Result<u64, Error> {
        let c = config(&env)?;
        require_admin(&c, &creator)?;
        if !ready(&c) {
            return Err(Error::TeamNotReady);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let id: u64 = env.storage().instance().get(&Key::Count).unwrap_or(0) + 1;
        env.storage().instance().set(&Key::Count, &id);
        let p = Proposal {
            to: to.clone(),
            amount,
            memo: memo.clone(),
            approvals: Vec::new(&env),
            rejections: Vec::new(&env),
            status: ACTIVE,
        };
        env.storage().persistent().set(&Key::Proposal(id), &p);
        env.events()
            .publish((symbol_short!("proposed"), id), (to, amount, memo));
        Ok(id)
    }

    pub fn approve(env: Env, caller: Address, id: u64) -> Result<(), Error> {
        let c = config(&env)?;
        require_admin(&c, &caller)?;
        let mut p = proposal(&env, id)?;
        if p.status != ACTIVE {
            return Err(Error::NotActive);
        }
        if p.approvals.contains(&caller) || p.rejections.contains(&caller) {
            return Err(Error::AlreadyVoted);
        }
        p.approvals.push_back(caller.clone());
        if p.approvals.len() >= c.threshold {
            p.status = APPROVED;
        }
        env.storage().persistent().set(&Key::Proposal(id), &p);
        env.events()
            .publish((symbol_short!("approved"), id), caller);
        Ok(())
    }

    pub fn reject(env: Env, caller: Address, id: u64) -> Result<(), Error> {
        let c = config(&env)?;
        require_admin(&c, &caller)?;
        let mut p = proposal(&env, id)?;
        if p.status != ACTIVE {
            return Err(Error::NotActive);
        }
        if p.approvals.contains(&caller) || p.rejections.contains(&caller) {
            return Err(Error::AlreadyVoted);
        }
        p.rejections.push_back(caller.clone());
        // rejected once the threshold can no longer be reached
        if p.rejections.len() > c.admins.len() - c.threshold {
            p.status = REJECTED;
        }
        env.storage().persistent().set(&Key::Proposal(id), &p);
        env.events()
            .publish((symbol_short!("rejected"), id), caller);
        Ok(())
    }

    /// Pays the recipient through the asset's SAC. Any admin may execute an approved proposal, only once.
    pub fn execute(env: Env, caller: Address, id: u64) -> Result<(), Error> {
        let c = config(&env)?;
        require_admin(&c, &caller)?;
        if !ready(&c) {
            return Err(Error::TeamNotReady);
        }
        let mut p = proposal(&env, id)?;
        if p.status != APPROVED {
            return Err(Error::NotApproved);
        }
        // state first, then the transfer (checks-effects-interactions)
        p.status = EXECUTED;
        env.storage().persistent().set(&Key::Proposal(id), &p);
        token::Client::new(&env, &c.asset).transfer(
            &env.current_contract_address(),
            &p.to,
            &p.amount,
        );
        env.events()
            .publish((symbol_short!("executed"), id), (p.to, p.amount, p.memo));
        Ok(())
    }

    /// Opens a one-time authorization for Trustless Work `fund_escrow`.
    ///
    /// The stored calls are exactly the two invocations that ask for this contract's signature:
    /// `fund_escrow` on `escrow`, then `transfer` of `token` from this treasury to that escrow.
    /// `expiration` is the first ledger sequence on which the approval is no longer valid.
    pub fn propose_auth(
        env: Env,
        creator: Address,
        escrow: Address,
        token: Address,
        amount: i128,
        expiration: u32,
    ) -> Result<u64, Error> {
        let c = config(&env)?;
        require_admin(&c, &creator)?;
        if !ready(&c) {
            return Err(Error::TeamNotReady);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if token != c.asset || escrow == token {
            return Err(Error::InvalidConfig);
        }
        if expiration <= env.ledger().sequence() {
            return Err(Error::Expired);
        }
        let mut calls = Vec::new(&env);
        calls.push_back(AuthCall {
            contract: escrow.clone(),
            fn_name: fund_symbol(&env),
            amount,
            counterparty: escrow.clone(),
            token: token.clone(),
        });
        calls.push_back(AuthCall {
            contract: token.clone(),
            fn_name: transfer_symbol(&env),
            amount,
            counterparty: escrow.clone(),
            token,
        });
        let id = next_id(&env, &Key::AuthCount);
        let p = AuthProposal {
            calls,
            expiration,
            approvals: Vec::new(&env),
            rejections: Vec::new(&env),
            status: ACTIVE,
        };
        env.storage().persistent().set(&Key::Auth(id), &p);
        env.events().publish(
            (Symbol::new(&env, "auth_proposed"), id),
            (escrow, amount, expiration),
        );
        Ok(id)
    }

    pub fn approve_auth(env: Env, caller: Address, id: u64) -> Result<(), Error> {
        vote_auth(&env, caller, id, true)
    }

    pub fn reject_auth(env: Env, caller: Address, id: u64) -> Result<(), Error> {
        vote_auth(&env, caller, id, false)
    }

    /// Replaces this contract's WASM. Two approvals are required (the configured threshold).
    /// The new WASM must already be uploaded. v1 treasuries do not have this function.
    pub fn propose_upgrade(
        env: Env,
        creator: Address,
        wasm_hash: BytesN<32>,
        expiration: u32,
    ) -> Result<u64, Error> {
        let c = config(&env)?;
        require_admin(&c, &creator)?;
        if !ready(&c) {
            return Err(Error::TeamNotReady);
        }
        if expiration <= env.ledger().sequence() {
            return Err(Error::Expired);
        }
        let id = next_id(&env, &Key::UpgradeCount);
        let p = UpgradeProposal {
            wasm_hash,
            expiration,
            approvals: Vec::new(&env),
            rejections: Vec::new(&env),
            status: ACTIVE,
        };
        env.storage().persistent().set(&Key::Upgrade(id), &p);
        env.events()
            .publish((Symbol::new(&env, "up_proposed"), id), expiration);
        Ok(id)
    }

    pub fn approve_upgrade(env: Env, caller: Address, id: u64) -> Result<(), Error> {
        vote_upgrade(&env, caller, id, true)
    }

    pub fn reject_upgrade(env: Env, caller: Address, id: u64) -> Result<(), Error> {
        vote_upgrade(&env, caller, id, false)
    }

    pub fn execute_upgrade(env: Env, caller: Address, id: u64) -> Result<(), Error> {
        let c = config(&env)?;
        require_admin(&c, &caller)?;
        if !ready(&c) {
            return Err(Error::TeamNotReady);
        }
        let mut p = upgrade_proposal(&env, id)?;
        if p.status == EXECUTED {
            return Err(Error::Consumed);
        }
        if p.status != APPROVED {
            return Err(Error::NotApproved);
        }
        if env.ledger().sequence() >= p.expiration {
            return Err(Error::Expired);
        }
        p.status = EXECUTED;
        env.storage().persistent().set(&Key::Upgrade(id), &p);
        env.deployer().update_current_contract_wasm(p.wasm_hash);
        env.events()
            .publish((Symbol::new(&env, "upgraded"), id), ());
        Ok(())
    }

    pub fn get_config(env: Env) -> Result<Config, Error> {
        config(&env)
    }

    pub fn get_proposal(env: Env, id: u64) -> Result<Proposal, Error> {
        proposal(&env, id)
    }

    pub fn proposal_count(env: Env) -> u64 {
        env.storage().instance().get(&Key::Count).unwrap_or(0)
    }

    pub fn get_auth_proposal(env: Env, id: u64) -> Result<AuthProposal, Error> {
        auth_proposal(&env, id)
    }

    pub fn get_upgrade_proposal(env: Env, id: u64) -> Result<UpgradeProposal, Error> {
        upgrade_proposal(&env, id)
    }
}

fn vote_auth(env: &Env, caller: Address, id: u64, approve: bool) -> Result<(), Error> {
    let c = config(env)?;
    require_admin(&c, &caller)?;
    let mut p = auth_proposal(env, id)?;
    if p.status != ACTIVE {
        return Err(Error::NotActive);
    }
    if p.approvals.contains(&caller) || p.rejections.contains(&caller) {
        return Err(Error::AlreadyVoted);
    }
    if approve {
        p.approvals.push_back(caller.clone());
        if p.approvals.len() >= c.threshold {
            p.status = APPROVED;
        }
    } else {
        p.rejections.push_back(caller.clone());
        if p.rejections.len() > c.admins.len() - c.threshold {
            p.status = REJECTED;
        }
    }
    env.storage().persistent().set(&Key::Auth(id), &p);
    Ok(())
}

fn vote_upgrade(env: &Env, caller: Address, id: u64, approve: bool) -> Result<(), Error> {
    let c = config(env)?;
    require_admin(&c, &caller)?;
    let mut p = upgrade_proposal(env, id)?;
    if p.status != ACTIVE {
        return Err(Error::NotActive);
    }
    if p.approvals.contains(&caller) || p.rejections.contains(&caller) {
        return Err(Error::AlreadyVoted);
    }
    if approve {
        p.approvals.push_back(caller.clone());
        if p.approvals.len() >= c.threshold {
            p.status = APPROVED;
        }
    } else {
        p.rejections.push_back(caller.clone());
        if p.rejections.len() > c.admins.len() - c.threshold {
            p.status = REJECTED;
        }
    }
    env.storage().persistent().set(&Key::Upgrade(id), &p);
    Ok(())
}

#[contractimpl]
impl CustomAccountInterface for Treasury {
    type Signature = u64;
    type Error = Error;

    /// Authorizes the attached invocation tree only when `signature` is an approved, unexpired,
    /// unused auth proposal and every context matches that proposal, in order.
    ///
    /// No key is consulted. The first admin, whoever deployed the contract, and any emergency
    /// key the caller might wish existed are all ignored: the only input is the proposal id.
    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        _signature_payload: soroban_sdk::crypto::Hash<32>,
        signature: u64,
        auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        let c = config(&env)?;
        if !ready(&c) {
            return Err(Error::TeamNotReady);
        }
        let mut p = auth_proposal(&env, signature)?;
        if p.status == CONSUMED {
            return Err(Error::Consumed);
        }
        if p.status != APPROVED || p.approvals.len() < c.threshold {
            return Err(Error::NotApproved);
        }
        if env.ledger().sequence() >= p.expiration {
            return Err(Error::Expired);
        }
        let treasury = env.current_contract_address();
        if p.calls.len() != auth_contexts.len() {
            return Err(Error::AuthMismatch);
        }
        for i in 0..p.calls.len() {
            if !call_matches(
                &env,
                &treasury,
                &p.calls.get(i).unwrap(),
                &auth_contexts.get(i).unwrap(),
            ) {
                return Err(Error::AuthMismatch);
            }
        }
        // One use. A later transaction that presents the same proposal is rejected, even with the same contexts.
        p.status = CONSUMED;
        env.storage().persistent().set(&Key::Auth(signature), &p);
        Ok(())
    }
}

#[cfg(test)]
mod test;
