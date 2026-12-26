use creative_portfolio_organizer_lib::plugins::peers::{JsonPeerRepository, Pairing};

const PIN: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

#[test]
fn revoked_device_stays_blocked_after_repository_restart() {
    let base = option_env!("CARGO_TARGET_TMPDIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target").join("test-tmp"));
    std::fs::create_dir_all(&base).unwrap();
    let mut nonce = [0u8; 16];
    getrandom::getrandom(&mut nonce).unwrap();
    let dir = base.join(format!("portfolio-peer-test-{}", hex::encode(nonce)));
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(&dir).unwrap();
    let path = dir.join("peers.json");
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
    let _ = std::fs::remove_dir_all(dir);
}
