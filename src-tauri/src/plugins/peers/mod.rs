//! Portfolio-scoped peer trust. The repository and key-vault traits are deliberately
//! narrow so platform adapters can use the app database and native secure storage.
use std::{collections::{HashMap, HashSet}, fs, path::PathBuf};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const MAX_MEMBERS: usize = 30;
const CODE_LEN: usize = 8;
const CODE_TTL_SECS: u64 = 5 * 60;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Peer {
    pub portfolio_id: String,
    pub device_id: String,
    /// SHA-256 digest of the peer TLS leaf certificate, normalized to lowercase hex.
    pub tls_pin: String,
    pub revoked: bool,
}

#[derive(Clone, Debug)]
struct Invite { portfolio_id: String, expires_at: u64 }

pub trait PeerRepository {
    fn peers(&self, portfolio_id: &str) -> Result<Vec<Peer>, String>;
    fn save_peer(&mut self, peer: Peer) -> Result<(), String>;
    fn set_revoked(&mut self, portfolio_id: &str, device_id: &str) -> Result<(), String>;
}

/// Durable trust metadata. The host should place this file under its private app
/// data directory. Private identity keys remain in `DeviceKeyVault`.
pub struct JsonPeerRepository { path: PathBuf }
impl JsonPeerRepository {
    pub fn new(path: impl Into<PathBuf>) -> Self { Self { path: path.into() } }
    fn read_all(&self) -> Result<Vec<Peer>, String> {
        match fs::read(&self.path) {
            Ok(bytes) if bytes.len() <= 256 * 1024 => serde_json::from_slice(&bytes).map_err(|_| "peer trust store is invalid".into()),
            Ok(_) => Err("peer trust store is too large".into()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(_) => Err("peer trust store unavailable".into()),
        }
    }
    fn write_all(&self, peers: &[Peer]) -> Result<(), String> {
        if let Some(parent) = self.path.parent() { fs::create_dir_all(parent).map_err(|_| "peer trust store unavailable")?; }
        let bytes = serde_json::to_vec(peers).map_err(|_| "peer trust store serialization failed")?;
        let mut nonce = [0u8; 16];
        getrandom::getrandom(&mut nonce).map_err(|_| "secure random unavailable")?;
        let mut temp = self.path.clone();
        temp.set_extension(format!("tmp-{}", hex::encode(nonce)));
        let write_res = (|| -> Result<(), String> {
            use std::io::Write;
            let mut opts = fs::OpenOptions::new();
            opts.create_new(true).write(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }
            let mut file = opts.open(&temp).map_err(|_| "peer trust store unavailable")?;
            file.write_all(&bytes).map_err(|_| "peer trust store unavailable")?;
            file.sync_all().map_err(|_| "peer trust store unavailable")?;
            drop(file);
            fs::rename(&temp, &self.path).map_err(|_| "peer trust store unavailable".to_string())
        })();
        if write_res.is_err() { let _ = fs::remove_file(&temp); }
        write_res
    }
}
impl PeerRepository for JsonPeerRepository {
    fn peers(&self, portfolio_id: &str) -> Result<Vec<Peer>, String> { Ok(self.read_all()?.into_iter().filter(|p| p.portfolio_id == portfolio_id).collect()) }
    fn save_peer(&mut self, peer: Peer) -> Result<(), String> {
        let mut peers = self.read_all()?;
        peers.retain(|p| !(p.portfolio_id == peer.portfolio_id && p.device_id == peer.device_id));
        peers.push(peer); self.write_all(&peers)
    }
    fn set_revoked(&mut self, portfolio_id: &str, device_id: &str) -> Result<(), String> {
        let mut peers = self.read_all()?;
        let peer = peers.iter_mut().find(|p| p.portfolio_id == portfolio_id && p.device_id == device_id).ok_or("device is not a member")?;
        peer.revoked = true; self.write_all(&peers)
    }
}

/// Implement with the native vault (Keychain, Android Keystore, Windows Credential
/// Manager, or Secret Service). Private key bytes must never be written to app files.
pub trait DeviceKeyVault {
    fn load_or_create_identity_key(&self, portfolio_id: &str) -> Result<Vec<u8>, String>;
    fn delete_identity_key(&self, portfolio_id: &str) -> Result<(), String>;
}

pub struct Pairing<R> { repository: R, invites: HashMap<String, Invite>, retired: HashSet<[u8; 32]> }

impl<R: PeerRepository> Pairing<R> {
    pub fn new(repository: R) -> Self { Self { repository, invites: HashMap::new(), retired: HashSet::new() } }
    pub fn repository(&self) -> &R { &self.repository }
    pub fn repository_mut(&mut self) -> &mut R { &mut self.repository }

    pub fn create_code(&mut self, portfolio_id: &str, now: u64) -> Result<String, String> {
        validate_id(portfolio_id)?;
        let members = self.repository.peers(portfolio_id)?.into_iter().filter(|p| !p.revoked).count();
        // The owner is a member too, so at most 29 additional devices can join.
        if members >= MAX_MEMBERS - 1 { return Err("portfolio membership limit reached".into()); }
        let alphabet = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
        for _ in 0..8 {
            let mut bytes = [0u8; CODE_LEN];
            getrandom::getrandom(&mut bytes).map_err(|_| "secure random unavailable")?;
            let code: String = bytes.iter().map(|b| alphabet[*b as usize % alphabet.len()] as char).collect();
            let digest: [u8; 32] = Sha256::digest(code.as_bytes()).into();
            if !self.invites.contains_key(&code) && !self.retired.contains(&digest) {
                self.invites.insert(code.clone(), Invite { portfolio_id: portfolio_id.into(), expires_at: now.saturating_add(CODE_TTL_SECS) });
                return Ok(code);
            }
        }
        Err("could not issue pairing code".into())
    }

    /// Called only after a SPAKE2 exchange has authenticated `code` and the owner
    /// has explicitly approved the displayed device. A code is consumed atomically.
    pub fn approve(&mut self, code: &str, requested_portfolio: &str, device_id: &str, tls_pin: &str, now: u64, owner_approved: bool) -> Result<(), String> {
        validate_id(requested_portfolio)?; validate_id(device_id)?; validate_pin(tls_pin)?;
        let invite = self.invites.get(code).ok_or("invalid or already used pairing code")?;
        if now >= invite.expires_at { self.invites.remove(code); self.retired.insert(Sha256::digest(code.as_bytes()).into()); return Err("pairing code expired".into()); }
        if invite.portfolio_id != requested_portfolio { return Err("pairing request belongs to another portfolio".into()); }
        if !owner_approved { return Err("pairing requires owner approval".into()); }
        let current = self.repository.peers(requested_portfolio)?;
        if current.iter().any(|p| p.device_id == device_id && !p.revoked) { return Err("device is already paired".into()); }
        if current.iter().filter(|p| !p.revoked).count() >= MAX_MEMBERS - 1 { return Err("portfolio membership limit reached".into()); }
        self.repository.save_peer(Peer { portfolio_id: requested_portfolio.into(), device_id: device_id.into(), tls_pin: tls_pin.to_ascii_lowercase(), revoked: false })?;
        self.invites.remove(code); self.retired.insert(Sha256::digest(code.as_bytes()).into());
        Ok(())
    }

    pub fn revoke(&mut self, portfolio_id: &str, device_id: &str) -> Result<(), String> {
        validate_id(portfolio_id)?; validate_id(device_id)?;
        self.repository.set_revoked(portfolio_id, device_id)
    }

    /// Invoke on every new request and again after loading persisted membership at
    /// startup. The transport must also verify a client certificate and TLS pin.
    pub fn authorize(&self, portfolio_id: &str, device_id: &str, presented_pin: &str) -> Result<(), String> {
        let peer = self.repository.peers(portfolio_id)?.into_iter().find(|p| p.device_id == device_id).ok_or("device is not a member")?;
        if peer.revoked { return Err("device trust has been revoked".into()); }
        if !constant_time_eq(peer.tls_pin.to_ascii_lowercase().as_bytes(), presented_pin.to_ascii_lowercase().as_bytes()) { return Err("peer TLS pin mismatch".into()); }
        Ok(())
    }
}

fn validate_id(value: &str) -> Result<(), String> {
    if value.is_empty() || value.len() > 128 || !value.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') { return Err("invalid identifier".into()); }
    Ok(())
}
fn validate_pin(value: &str) -> Result<(), String> {
    if value.len() != 64 || !value.bytes().all(|b| b.is_ascii_hexdigit()) { return Err("invalid TLS certificate pin".into()); }
    Ok(())
}
fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() { return false; }
    a.iter().zip(b).fold(0u8, |diff, (x, y)| diff | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;
    #[derive(Default)] struct Repo { peers: Vec<Peer> }
    impl PeerRepository for Repo {
        fn peers(&self, id: &str) -> Result<Vec<Peer>, String> { Ok(self.peers.iter().filter(|p| p.portfolio_id == id).cloned().collect()) }
        fn save_peer(&mut self, peer: Peer) -> Result<(), String> { self.peers.retain(|p| !(p.portfolio_id == peer.portfolio_id && p.device_id == peer.device_id)); self.peers.push(peer); Ok(()) }
        fn set_revoked(&mut self, portfolio: &str, device: &str) -> Result<(), String> {
            let peer = self.peers.iter_mut().find(|p| p.portfolio_id == portfolio && p.device_id == device).ok_or("device is not a member")?;
            peer.revoked = true; Ok(())
        }
    }
    const PIN: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    #[test] fn codes_are_expiring_single_use_and_require_approval() {
        let mut p = Pairing::new(Repo::default()); let code = p.create_code("portfolio-a", 100).unwrap();
        assert!(p.approve("wrong", "portfolio-a", "device-b", PIN, 101, true).is_err());
        assert!(p.approve(&code, "portfolio-a", "device-b", PIN, 101, false).is_err());
        p.approve(&code, "portfolio-a", "device-b", PIN, 101, true).unwrap();
        assert!(p.approve(&code, "portfolio-a", "device-c", PIN, 102, true).is_err());
        let expired = p.create_code("portfolio-a", 200).unwrap();
        assert!(p.approve(&expired, "portfolio-a", "device-c", PIN, 501, true).is_err());
    }
    #[test] fn rejects_cross_portfolio_requests_and_enforces_group_cap() {
        let mut p = Pairing::new(Repo::default()); let code = p.create_code("portfolio-a", 0).unwrap();
        assert!(p.approve(&code, "portfolio-b", "device-b", PIN, 1, true).is_err());
        p.approve(&code, "portfolio-a", "device-b", PIN, 1, true).unwrap();
        for n in 2..=MAX_MEMBERS - 1 {
            let code = p.create_code("portfolio-a", 2).unwrap();
            p.approve(&code, "portfolio-a", &format!("device-{n}"), PIN, 3, true).unwrap();
        }
        assert!(p.create_code("portfolio-a", 4).is_err());
        assert!(p.authorize("portfolio-b", "device-b", PIN).is_err());
    }
    #[test] fn revocation_blocks_access_and_wrong_pins_fail() {
        let mut p = Pairing::new(Repo::default()); let code = p.create_code("portfolio-a", 0).unwrap();
        p.approve(&code, "portfolio-a", "device-b", PIN, 1, true).unwrap();
        assert!(p.authorize("portfolio-a", "device-b", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb").is_err());
        p.revoke("portfolio-a", "device-b").unwrap();
        assert!(p.authorize("portfolio-a", "device-b", PIN).is_err());
    }
}
