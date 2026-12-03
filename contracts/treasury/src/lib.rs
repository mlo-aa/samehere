#![no_std]
//! samehere treasury: a shared account for a community, on Stellar testnet.
//!
//! * `admins` approve payments; no single admin can move money (`threshold` approvals are needed).
//! * The organization DECLARES a team (for example 2 of 3). The contract itself refuses to propose or execute a payment until the
//!   chain state matches the declaration (members >= declared members and threshold >= declared threshold).
//! * The treasury address is this contract's address. Deposits arrive as a Stellar Asset Contract (SAC) `transfer` to it.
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
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Config,
    Count,
    Proposal(u64),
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
        save(&env, &Config { admins, threshold, asset, declared_threshold, declared_members });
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
        let id: u64 = env.storage().instance().get(&Key::Count).unwrap_or(0) + 1;
        env.storage().instance().set(&Key::Count, &id);
        let p = Proposal { to: to.clone(), amount, memo: memo.clone(), approvals: Vec::new(&env), rejections: Vec::new(&env), status: ACTIVE };
        env.storage().persistent().set(&Key::Proposal(id), &p);
        env.events().publish((symbol_short!("proposed"), id), (to, amount, memo));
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
        env.events().publish((symbol_short!("approved"), id), caller);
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
        env.events().publish((symbol_short!("rejected"), id), caller);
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
        token::Client::new(&env, &c.asset).transfer(&env.current_contract_address(), &p.to, &p.amount);
        env.events().publish((symbol_short!("executed"), id), (p.to, p.amount, p.memo));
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
}

#[cfg(test)]
mod test;
