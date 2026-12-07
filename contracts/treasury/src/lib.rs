#![no_std]
//! samehere treasury: a shared account for a community, on Stellar testnet.
//!
//! * `admins` approve payments; no single admin can move money (`threshold` approvals are needed).
//! * The organization DECLARES a team (for example 2 of 3). The contract itself refuses to propose or execute a payment until the
//!   chain state matches the declaration (members >= declared members and threshold >= declared threshold).
//! * The treasury address is this contract's address. Deposits arrive as a Stellar Asset Contract (SAC) `transfer` to it.
//! * v2: the team can change after setup, always by threshold: `propose_replace` swaps one admin for another, `propose_upgrade`
//!   changes the contract code. Both are proposals voted with `approve` and applied by `execute`, like a payment.
//! * v2 emergency recovery (RISK, see contracts/README.md): the OWNER (the first admin) can `start_recovery` of the declared team
//!   with a 7-day wait; any current admin can `cancel_recovery` during it. It exists for the case where so many admins lost
//!   their keys that the threshold can never be reached again.
//! * `execute` pays the recipient through the asset's SAC and publishes an `executed` event with the receipt fingerprint (memo).
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, BytesN, Env, Vec,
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
    /// The proposal was opened before an emergency recovery replaced the team: it can no longer be voted or executed.
    Stale = 15,
    NotOwner = 16,
    RecoveryPending = 17,
    NoRecovery = 18,
    TooEarly = 19,
    InvalidRecovery = 20,
}

/// The contract version (the app reads it to tell v2 treasuries from v1, which has no such function).
pub const VERSION: u32 = if cfg!(feature = "v3") { 3 } else { 2 };
/// Wait between `start_recovery` and `finish_recovery`: long enough for any admin to notice and cancel.
pub const RECOVERY_DELAY_SECS: u64 = 7 * 24 * 60 * 60;

#[contracttype]
#[derive(Clone)]
enum Key {
    Config,
    Count,
    Proposal(u64),
    Recovery,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admins: Vec<Address>,
    pub threshold: u32,
    pub asset: Address,
    pub declared_threshold: u32,
    pub declared_members: u32,
    /// The creator (first admin), the only one who can start an emergency recovery. Follows the seat if that admin is replaced.
    pub owner: Address,
    /// Raised by every emergency recovery: proposals opened before it become stale.
    pub epoch: u32,
}

/// A pending emergency recovery: the declared team that takes over at `ready_at` (ledger time, seconds) unless an admin cancels.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Recovery {
    pub admins: Vec<Address>,
    pub threshold: u32,
    pub ready_at: u64,
}

/// 0 = active, 1 = approved, 2 = executed, 3 = rejected
pub const ACTIVE: u32 = 0;
pub const APPROVED: u32 = 1;
pub const EXECUTED: u32 = 2;
pub const REJECTED: u32 = 3;

/// What a proposal does: 0 pays `to`, 1 replaces admin `old` by `to`, 2 upgrades the contract to the code whose hash is `memo`.
pub const PAY: u32 = 0;
pub const REPLACE: u32 = 1;
pub const UPGRADE: u32 = 2;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Proposal {
    pub to: Address,
    pub amount: i128,
    pub memo: BytesN<32>,
    pub approvals: Vec<Address>,
    pub rejections: Vec<Address>,
    pub status: u32,
    pub kind: u32,
    pub old: Option<Address>,
    pub epoch: u32,
}

fn config(env: &Env) -> Result<Config, Error> {
    env.storage().instance().get(&Key::Config).ok_or(Error::NotInitialized)
}

fn save(env: &Env, c: &Config) {
    env.storage().instance().set(&Key::Config, c);
}

fn require_admin(c: &Config, who: &Address) -> Result<(), Error> {
    who.require_auth();
    if c.admins.contains(who) { Ok(()) } else { Err(Error::NotAdmin) }
}

fn ready(c: &Config) -> bool {
    c.admins.len() >= c.declared_members && c.threshold >= c.declared_threshold
}

/// Stores a new active proposal and returns its id.
fn open(env: &Env, c: &Config, kind: u32, to: Address, amount: i128, memo: BytesN<32>, old: Option<Address>) -> u64 {
    let id: u64 = env.storage().instance().get(&Key::Count).unwrap_or(0) + 1;
    env.storage().instance().set(&Key::Count, &id);
    let p = Proposal { to, amount, memo, approvals: Vec::new(env), rejections: Vec::new(env), status: ACTIVE, kind, old, epoch: c.epoch };
    env.storage().persistent().set(&Key::Proposal(id), &p);
    id
}

fn proposal(env: &Env, id: u64) -> Result<Proposal, Error> {
    env.storage().persistent().get(&Key::Proposal(id)).ok_or(Error::NoSuchProposal)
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
        if n == 0 || threshold == 0 || threshold > n || declared_threshold == 0 || declared_members < declared_threshold || n > declared_members {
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
        let owner = admins.get(0).unwrap();
        save(&env, &Config { admins, threshold, asset, declared_threshold, declared_members, owner, epoch: 0 });
        env.storage().instance().set(&Key::Count, &0u64);
        Ok(())
    }

    /// Team bootstrap, only while the threshold is 1 (a lone admin can decide alone). Same rules as the app's chain port:
    /// no seat beyond the declared team, and the LAST seat comes in together with the declared threshold.
    pub fn add_member(env: Env, caller: Address, member: Address, new_threshold: Option<u32>) -> Result<(), Error> {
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
        if c.admins.len() != c.declared_members || c.threshold >= c.declared_threshold || new_threshold != c.declared_threshold {
            return Err(Error::InvalidTeamChange);
        }
        c.threshold = new_threshold;
        save(&env, &c);
        Ok(())
    }

    /// Opens a payment proposal. `memo` is the SHA-256 of the receipt. Refused until the declared team is in place.
    pub fn propose(env: Env, creator: Address, to: Address, amount: i128, memo: BytesN<32>) -> Result<u64, Error> {
        let c = config(&env)?;
        require_admin(&c, &creator)?;
        if !ready(&c) {
            return Err(Error::TeamNotReady);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let id = open(&env, &c, PAY, to.clone(), amount, memo.clone(), None);
        env.events().publish((symbol_short!("proposed"), id), (to, amount, memo));
        Ok(id)
    }

    /// Opens a proposal to replace admin `old` by `new` (any admin may propose it; `threshold` approvals apply it). The threshold,
    /// the declared team and the other admins do not change. Works at any time, also while the team is not complete.
    pub fn propose_replace(env: Env, creator: Address, old: Address, new: Address) -> Result<u64, Error> {
        let c = config(&env)?;
        require_admin(&c, &creator)?; if cfg!(feature = "v3") && c.admins.len() < c.declared_members { return Err(Error::TeamNotReady); } // v3: replace only a complete team
        if !c.admins.contains(&old) {
            return Err(Error::InvalidTeamChange);
        }
        if c.admins.contains(&new) {
            return Err(Error::AlreadyMember);
        }
        let id = open(&env, &c, REPLACE, new.clone(), 0, BytesN::from_array(&env, &[0u8; 32]), Some(old.clone()));
        env.events().publish((symbol_short!("replace"), id), (old, new));
        Ok(id)
    }

    /// Opens a proposal to run the contract with other code (`wasm_hash` of an uploaded WASM). Same approvals as any proposal.
    pub fn propose_upgrade(env: Env, creator: Address, wasm_hash: BytesN<32>) -> Result<u64, Error> {
        let c = config(&env)?;
        require_admin(&c, &creator)?;
        let id = open(&env, &c, UPGRADE, env.current_contract_address(), 0, wasm_hash.clone(), None);
        env.events().publish((symbol_short!("upgrade"), id), wasm_hash);
        Ok(id)
    }

    pub fn approve(env: Env, caller: Address, id: u64) -> Result<(), Error> {
        let c = config(&env)?;
        require_admin(&c, &caller)?;
        let mut p = proposal(&env, id)?;
        if p.epoch != c.epoch {
            return Err(Error::Stale);
        }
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
        env.events().publish((symbol_short!("approved"), id), caller);
        Ok(())
    }

    pub fn reject(env: Env, caller: Address, id: u64) -> Result<(), Error> {
        let c = config(&env)?;
        require_admin(&c, &caller)?;
        let mut p = proposal(&env, id)?;
        if p.epoch != c.epoch {
            return Err(Error::Stale);
        }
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
        env.events().publish((symbol_short!("rejected"), id), caller);
        Ok(())
    }

    /// Applies an approved proposal, once, and any admin may do it: pays the recipient through the asset's SAC (the team must be
    /// ready), swaps an admin, or upgrades the contract.
    pub fn execute(env: Env, caller: Address, id: u64) -> Result<(), Error> {
        let mut c = config(&env)?;
        require_admin(&c, &caller)?;
        let mut p = proposal(&env, id)?;
        if p.epoch != c.epoch {
            return Err(Error::Stale);
        }
        if p.status != APPROVED {
            return Err(Error::NotApproved);
        }
        if p.kind == PAY && !ready(&c) {
            return Err(Error::TeamNotReady);
        }
        // state first, then the effect (checks-effects-interactions)
        p.status = EXECUTED;
        env.storage().persistent().set(&Key::Proposal(id), &p);
        match p.kind {
            REPLACE => {
                // the team may have changed since it was proposed: check again against the chain state of now
                let old = p.old.clone().ok_or(Error::InvalidTeamChange)?;
                let seat = c.admins.first_index_of(&old).ok_or(Error::InvalidTeamChange)?;
                if c.admins.contains(&p.to) {
                    return Err(Error::InvalidTeamChange);
                }
                c.admins.set(seat, p.to.clone());
                if c.owner == old {
                    c.owner = p.to.clone();
                }
                save(&env, &c);
                env.events().publish((symbol_short!("replaced"), id), (old, p.to));
            }
            UPGRADE => {
                env.deployer().update_current_contract_wasm(p.memo.clone());
                env.events().publish((symbol_short!("upgraded"), id), p.memo);
            }
            _ => {
                token::Client::new(&env, &c.asset).transfer(&env.current_contract_address(), &p.to, &p.amount);
                env.events().publish((symbol_short!("executed"), id), (p.to, p.amount, p.memo));
            }
        }
        Ok(())
    }

    /// EMERGENCY RECOVERY, step 1 (owner only). Names the declared team (exactly `declared_members` admins and the declared
    /// threshold) that takes over after `RECOVERY_DELAY_SECS`. Nothing changes until `finish_recovery`.
    pub fn start_recovery(env: Env, caller: Address, admins: Vec<Address>, threshold: u32) -> Result<(), Error> {
        let c = config(&env)?;
        caller.require_auth();
        if caller != c.owner {
            return Err(Error::NotOwner);
        }
        if env.storage().instance().has(&Key::Recovery) {
            return Err(Error::RecoveryPending);
        }
        let n = admins.len();
        if n != c.declared_members || threshold != c.declared_threshold {
            return Err(Error::InvalidRecovery);
        }
        for i in 0..n {
            for j in (i + 1)..n {
                if admins.get(i).unwrap() == admins.get(j).unwrap() {
                    return Err(Error::InvalidRecovery);
                }
            }
        }
        let ready_at = env.ledger().timestamp() + RECOVERY_DELAY_SECS;
        env.storage().instance().set(&Key::Recovery, &Recovery { admins, threshold, ready_at });
        env.events().publish((symbol_short!("recstart"),), ready_at);
        Ok(())
    }

    /// Any CURRENT admin stops a pending recovery (the safeguard against a misused owner key).
    pub fn cancel_recovery(env: Env, caller: Address) -> Result<(), Error> {
        let c = config(&env)?;
        require_admin(&c, &caller)?;
        if !env.storage().instance().has(&Key::Recovery) {
            return Err(Error::NoRecovery);
        }
        env.storage().instance().remove(&Key::Recovery);
        env.events().publish((symbol_short!("reccancel"),), caller);
        Ok(())
    }

    /// Step 2 (owner only, after the wait): the named team replaces the admins and the threshold. Proposals opened before are stale.
    pub fn finish_recovery(env: Env, caller: Address) -> Result<(), Error> {
        let mut c = config(&env)?;
        caller.require_auth();
        if caller != c.owner {
            return Err(Error::NotOwner);
        }
        let r: Recovery = env.storage().instance().get(&Key::Recovery).ok_or(Error::NoRecovery)?;
        if env.ledger().timestamp() < r.ready_at {
            return Err(Error::TooEarly);
        }
        c.admins = r.admins;
        c.threshold = r.threshold;
        c.epoch += 1;
        save(&env, &c);
        env.storage().instance().remove(&Key::Recovery);
        env.events().publish((symbol_short!("recdone"),), c.epoch);
        Ok(())
    }

    pub fn get_recovery(env: Env) -> Option<Recovery> {
        env.storage().instance().get(&Key::Recovery)
    }

    pub fn version(_env: Env) -> u32 {
        VERSION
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
}

#[cfg(test)]
mod test;
