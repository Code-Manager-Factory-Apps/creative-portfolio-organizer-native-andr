use creative_portfolio_organizer_lib::plugins::peers::{JsonPeerRepository, Pairing, PeerRepository};

const PIN: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

#[test]
fn revoked_device_stays_blocked_after_repository_restart() {
    let path = std::env::temp_dir().join(format!("portfolio-peer-test-{}", std::process::id()));
    let _ = std::fs::remove_file(&path);
    {
        let repo = JsonPeerRepository::new(&path);
        let mut pairing = Pairing::new(repo);
        let code = pairing.create_code("portfolio-a", 10).unwrap();
        pairing.approve(&code, "portfolio-a", "device-b", PIN, 11, true).unwrap();
        pairing.authorize("portfolio-a", "device-b", PIN).unwrap();
        pairing.revoke("portfolio-a", "device-b").unwrap();
    }
    let restarted = Pairing::new(JsonPeerRepository::new(&path));
    assert!(restarted.authorize("portfolio-a", "device-b", PIN).is_err());
    let _ = std::fs::remove_file(path);
}
