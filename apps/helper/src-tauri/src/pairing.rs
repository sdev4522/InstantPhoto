//! Pairing (spec §5.1): one-time pairing token (32 bytes, base64url, 10 min) shown as QR, plus a 6-digit code for
//! manual entry (same one-time rules). Device tokens are 32 random bytes; only their SHA-256 is stored.
//! 5 wrong attempts → pairing locked for 5 minutes. Max 5 phones.

use crate::errors::Reason;
use base64::Engine;
use rand::RngCore;
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};

pub const PAIR_TTL: Duration = Duration::from_secs(600);
pub const MAX_PHONES: usize = 5;
const MAX_FAILS: usize = 5;
const LOCK: Duration = Duration::from_secs(300);

pub fn random_token() -> String {
    let mut b = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut b);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(b)
}

pub fn hash_token(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

pub struct Pairing {
    token: String,
    code: String,
    issued: Instant,
    used: bool,
    fails: Vec<Instant>,
    locked_until: Option<Instant>,
}

impl Default for Pairing {
    fn default() -> Self {
        Self::new()
    }
}

impl Pairing {
    pub fn new() -> Self {
        let mut p = Pairing { token: String::new(), code: String::new(), issued: Instant::now(), used: false, fails: vec![], locked_until: None };
        p.renew();
        p
    }

    /// New QR → the previous token and code stop working.
    pub fn renew(&mut self) {
        self.token = random_token();
        self.code = format!("{:06}", rand::random::<u32>() % 1_000_000);
        self.issued = Instant::now();
        self.used = false;
    }

    pub fn token(&mut self) -> &str {
        if self.expired() {
            self.renew();
        }
        &self.token
    }
    pub fn code(&mut self) -> &str {
        if self.expired() {
            self.renew();
        }
        &self.code
    }
    pub fn expired(&self) -> bool {
        self.used || self.issued.elapsed() > PAIR_TTL
    }
    pub fn seconds_left(&self) -> u64 {
        PAIR_TTL.saturating_sub(self.issued.elapsed()).as_secs()
    }

    /// Consumes the token on success. `now` is injectable for tests.
    pub fn verify_at(&mut self, presented: &str, now: Instant) -> Result<(), Reason> {
        if let Some(until) = self.locked_until {
            if now < until {
                return Err(Reason::PairingLocked);
            }
            self.locked_until = None;
            self.fails.clear();
        }
        let fresh = !self.used && now.duration_since(self.issued) <= PAIR_TTL;
        let matches = !presented.is_empty() && (ct_eq(presented, &self.token) || ct_eq(presented, &self.code));
        if fresh && matches {
            self.used = true;
            self.fails.clear();
            return Ok(());
        }
        self.fails.retain(|t| now.duration_since(*t) < LOCK);
        self.fails.push(now);
        if self.fails.len() >= MAX_FAILS {
            self.locked_until = Some(now + LOCK);
        }
        Err(Reason::BadPairingToken)
    }

    pub fn verify(&mut self, presented: &str) -> Result<(), Reason> {
        self.verify_at(presented, Instant::now())
    }
}

/// Constant-time compare (LAN brute force must not learn prefixes from timing).
fn ct_eq(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_is_one_time() {
        let mut p = Pairing::new();
        let t = p.token().to_string();
        assert!(p.verify(&t).is_ok());
        assert_eq!(p.verify(&t), Err(Reason::BadPairingToken));
    }

    #[test]
    fn code_works_and_renew_invalidates_old() {
        let mut p = Pairing::new();
        let old = p.code().to_string();
        p.renew();
        assert_eq!(p.verify(&old).is_ok(), old == p.code()); // astronomically unlikely to collide
        let c = p.code().to_string();
        assert!(p.verify(&c).is_ok());
    }

    #[test]
    fn expires_after_ten_minutes() {
        let mut p = Pairing::new();
        let t = p.token().to_string();
        let later = Instant::now() + PAIR_TTL + Duration::from_secs(1);
        assert_eq!(p.verify_at(&t, later), Err(Reason::BadPairingToken));
    }

    #[test]
    fn five_wrong_tries_lock_for_five_minutes() {
        let mut p = Pairing::new();
        let t = p.token().to_string();
        let now = Instant::now();
        for _ in 0..5 {
            assert_eq!(p.verify_at("nope", now), Err(Reason::BadPairingToken));
        }
        assert_eq!(p.verify_at(&t, now), Err(Reason::PairingLocked));
        // after the lock, a fresh QR works again
        p.renew();
        let t2 = p.token().to_string();
        assert_eq!(p.verify_at(&t2, now + Duration::from_secs(1)), Err(Reason::PairingLocked));
        assert!(p.verify_at(&t2, now + LOCK + Duration::from_secs(1)).is_ok());
    }

    #[test]
    fn hash_is_stable_hex() {
        assert_eq!(hash_token("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_eq!(random_token().len(), 43);
    }
}
