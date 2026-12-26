use creative_portfolio_organizer_lib::ingest::{self, ItemResult, Progress, ProgressSink};
use std::{io::Cursor, path::PathBuf, sync::{atomic::AtomicBool, Mutex}};

#[derive(Default)] struct Events(Mutex<Vec<Progress>>);
impl ProgressSink for Events { fn progress(&self, value: Progress) { self.0.lock().unwrap().push(value); } }
fn dirs(label: &str) -> (PathBuf, PathBuf) {
    let root = std::env::temp_dir().join(format!("portfolio-ingest-{label}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root); (root.join("stage"), root.join("assets"))
}

#[test]
fn streams_text_emits_progress_and_deduplicates_without_partial_assets() {
    let (stage, assets) = dirs("text"); let events = Events::default(); let cancelled = AtomicBool::new(false);
    let input = b"A small poem\nwith two lines.".to_vec();
    let first = ingest::ingest_one("grant-file-00000001", "poem.md", Cursor::new(input.clone()), &stage, &assets, &cancelled, &events);
    assert!(matches!(first, ItemResult::Imported { .. }));
    assert!(!events.0.lock().unwrap().is_empty());
    let second = ingest::ingest_one("grant-file-00000002", "copy.md", Cursor::new(input), &stage, &assets, &cancelled, &events);
    assert!(matches!(second, ItemResult::Duplicate { .. }));
    assert_eq!(std::fs::read_dir(&assets).unwrap().count(), 1);
    assert_eq!(std::fs::read_dir(&stage).unwrap().count(), 0);
}

#[test]
fn malformed_input_and_cancellation_publish_no_asset() {
    let (stage, assets) = dirs("reject"); let events = Events::default();
    let malformed = ingest::ingest_one("grant-file-00000001", "broken.png", Cursor::new(b"not a png"), &stage, &assets, &AtomicBool::new(false), &events);
    assert!(matches!(malformed, ItemResult::Failed { .. }));
    let cancelled = ingest::ingest_one("grant-file-00000002", "poem.txt", Cursor::new(b"hello"), &stage, &assets, &AtomicBool::new(true), &events);
    assert!(matches!(cancelled, ItemResult::Cancelled { .. }));
    assert_eq!(std::fs::read_dir(&assets).unwrap().count(), 0);
    assert_eq!(std::fs::read_dir(&stage).unwrap().count(), 0);
}

#[test]
fn nested_content_uri_stream_uses_grant_provider_and_revocation_is_reported() {
    use creative_portfolio_organizer_lib::plugins::device_files::GrantRegistry;
    let registry = GrantRegistry::default();
    registry.register_provider("provider-grant-00001".into(), "note.txt".into(), || Ok(Box::new(Cursor::new(b"a note".to_vec())))).unwrap();
    let (name, mut stream) = registry.open("provider-grant-00001").unwrap();
    let mut bytes = Vec::new(); std::io::Read::read_to_end(&mut stream, &mut bytes).unwrap();
    assert_eq!(name, "note.txt"); assert_eq!(bytes, b"a note");
    registry.revoke("provider-grant-00001").unwrap();
    assert!(registry.open("provider-grant-00001").is_err());
}
