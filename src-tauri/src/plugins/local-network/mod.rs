//! Local pairing exchange primitives. Discovery adapters may announce this service
//! over mDNS or expose a manually entered LAN address; no internet rendezvous exists.
use spake2::{Ed25519Group, Identity, Password, Spake2};
use hmac::{Hmac, Mac};
use sha2::Sha256;

pub const SERVICE_TYPE: &str = "_portfolio-pair._tcp.local.";

/// One side of the SPAKE2 password-authenticated exchange. The peer sends the
/// returned message over the LAN and passes its message to `finish`.
pub struct PakeExchange(Spake2<Ed25519Group>);
pub struct PakeSession(Vec<u8>);
impl PakeExchange {
    pub fn begin(code: &str, portfolio_id: &str, device_id: &str, owner_side: bool) -> (Self, Vec<u8>) {
        let identity = format!("portfolio:{portfolio_id}:device:{device_id}");
        let (state, message) = if owner_side {
            Spake2::<Ed25519Group>::start_a(&Password::new(code.as_bytes()), &Identity::new(b"owner"), &Identity::new(identity.as_bytes()))
        } else {
            Spake2::<Ed25519Group>::start_b(&Password::new(code.as_bytes()), &Identity::new(b"owner"), &Identity::new(identity.as_bytes()))
        };
        (Self(state), message)
    }
    pub fn finish(self, peer_message: &[u8]) -> Result<PakeSession, String> {
        self.0.finish(peer_message).map(PakeSession).map_err(|_| "pairing authentication failed".into())
    }
}
impl PakeSession {
    /// Send this role-specific confirmation and require the other side's matching
    /// confirmation before considering pairing authenticated. This detects a wrong
    /// short code; SPAKE2 key derivation alone does not provide key confirmation.
    pub fn confirmation(&self, role: u8) -> Result<[u8; 32], String> {
        if role > 1 { return Err("invalid confirmation role".into()); }
        let mut mac = Hmac::<Sha256>::new_from_slice(&self.0).map_err(|_| "invalid pairing key")?;
        mac.update(b"portfolio-pair-confirm-v1"); mac.update(&[role]);
        Ok(mac.finalize().into_bytes().into())
    }
    pub fn verify_peer(&self, peer_role: u8, tag: &[u8]) -> Result<(), String> {
        let expected = self.confirmation(peer_role)?;
        if tag.len() != expected.len() { return Err("pairing authentication failed".into()); }
        let mut mac = Hmac::<Sha256>::new_from_slice(&self.0).map_err(|_| "invalid pairing key")?;
        mac.update(b"portfolio-pair-confirm-v1"); mac.update(&[peer_role]);
        mac.verify_slice(tag).map_err(|_| "pairing authentication failed".into())
    }
}

/// Discovery implementations must bind advertisements to a local interface and
/// validate the resolved address as RFC1918, IPv4 link-local, or IPv6 local.
pub trait LocalDiscovery {
    fn publish(&self, portfolio_id: &str, port: u16) -> Result<(), String>;
    fn nearby(&self) -> Result<Vec<DiscoveredPeer>, String>;
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DiscoveredPeer { pub device_id: String, pub portfolio_id: String, pub address: String, pub port: u16 }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pake_requires_matching_code_and_key_confirmation() {
        let (owner, owner_msg) = PakeExchange::begin("CODE-123", "portfolio-a", "device-b", true);
        let (device, device_msg) = PakeExchange::begin("CODE-123", "portfolio-a", "device-b", false);
        let owner_session = owner.finish(&device_msg).unwrap();
        let device_session = device.finish(&owner_msg).unwrap();
        let owner_tag = owner_session.confirmation(0).unwrap();
        let device_tag = device_session.confirmation(1).unwrap();
        owner_session.verify_peer(1, &device_tag).unwrap();
        device_session.verify_peer(0, &owner_tag).unwrap();

        let (wrong_side, _) = PakeExchange::begin("wrong-code", "portfolio-a", "device-b", false);
        let wrong_session = wrong_side.finish(&owner_msg).unwrap();
        assert!(owner_session.verify_peer(1, &wrong_session.confirmation(1).unwrap()).is_err());
        assert!(wrong_session.verify_peer(0, &owner_tag).is_err());
    }
}
