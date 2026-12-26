use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};
use std::sync::Mutex;

mod store;
use store::{PortfolioKind, PortableBundle, Scope, Store, StoredRecord};

pub mod ingest;
pub mod plugins;
pub mod export;

const CONTRACT_VERSION: u8 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
enum LayoutId {
    Editorial,
    GalleryGrid,
    MinimalList,
    Cinematic,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum ColorMode {
    Light,
    Dark,
    System,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum MediaKind {
    Image,
    Audio,
    Text,
    Pdf,
    Other,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct PublicPortfolio {
    title: String,
    about: String,
    layout: LayoutId,
    #[serde(rename = "colorMode")]
    color_mode: ColorMode,
    accent: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    cover: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct PublicPiece {
    id: String,
    title: String,
    kind: MediaKind,
    description: String,
    position: u32,
    assets: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct PublicCollection {
    id: String,
    title: String,
    description: String,
    pieces: Vec<PublicPiece>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct PublicSnapshot {
    #[serde(rename = "snapshotVersion")]
    snapshot_version: u8,
    portfolio: PublicPortfolio,
    collections: Vec<PublicCollection>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct FixtureRoundTrip {
    version: u8,
    fixture: PublicSnapshot,
}

fn valid_handle(handle: &str) -> bool {
    let Some(value) = handle.strip_prefix("asset:") else { return false };
    value.len() >= 16 && value.len() <= 128 && value.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn validate(input: FixtureRoundTrip) -> Result<FixtureRoundTrip, String> {
    if input.version != CONTRACT_VERSION || input.fixture.snapshot_version != CONTRACT_VERSION {
        return Err("unsupported contract version".into());
    }
    if input.fixture.portfolio.title.trim().is_empty() || input.fixture.portfolio.title.len() > 200 {
        return Err("invalid portfolio title".into());
    }
    let accent = input.fixture.portfolio.accent.as_str();
    if accent.len() != 7 || !accent.starts_with('#') || !accent[1..].bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("invalid accent color".into());
    }
    if let Some(handle) = &input.fixture.portfolio.cover {
        if !valid_handle(handle) { return Err("invalid asset handle".into()); }
    }
    for collection in &input.fixture.collections {
        if collection.id.is_empty() || collection.title.len() > 200 { return Err("invalid collection".into()); }
        for piece in &collection.pieces {
            if piece.id.is_empty() || piece.title.len() > 200 || piece.description.len() > 4000 {
                return Err("invalid piece".into());
            }
            if piece.assets.iter().any(|handle| !valid_handle(handle)) {
                return Err("invalid asset handle".into());
            }
        }
    }
    Ok(input)
}

#[tauri::command]
fn roundtrip_fixture(input: FixtureRoundTrip) -> Result<FixtureRoundTrip, String> {
    validate(input)
}

struct StorageState(Mutex<Store>);
fn scope(portfolio_id: String, portfolio_kind: PortfolioKind) -> Scope { Scope { portfolio_id, portfolio_kind } }

#[tauri::command]
fn storage_list(state: tauri::State<'_, StorageState>, portfolio_id: String, portfolio_kind: PortfolioKind) -> Result<Vec<StoredRecord>, String> {
    state.0.lock().map_err(|_| "storage lock poisoned")?.list(&scope(portfolio_id, portfolio_kind))
}
#[tauri::command]
fn storage_get(state: tauri::State<'_, StorageState>, portfolio_id: String, portfolio_kind: PortfolioKind, id: String) -> Result<Option<StoredRecord>, String> {
    state.0.lock().map_err(|_| "storage lock poisoned")?.get(&scope(portfolio_id, portfolio_kind), &id)
}
#[tauri::command]
fn storage_upsert(app: tauri::AppHandle, state: tauri::State<'_, StorageState>, portfolio_id: String, portfolio_kind: PortfolioKind, id: String, data: serde_json::Value) -> Result<StoredRecord, String> {
    let target = scope(portfolio_id, portfolio_kind);
    let record = state.0.lock().map_err(|_| "storage lock poisoned")?.upsert(&target, &id, data)?;
    let _ = app.emit("storage://changed", serde_json::json!({"portfolioId": target.portfolio_id, "records": [record.clone()]}));
    Ok(record)
}
#[tauri::command]
fn storage_remove(app: tauri::AppHandle, state: tauri::State<'_, StorageState>, portfolio_id: String, portfolio_kind: PortfolioKind, id: String) -> Result<bool, String> {
    let target = scope(portfolio_id, portfolio_kind);
    let removed = state.0.lock().map_err(|_| "storage lock poisoned")?.remove(&target, &id)?;
    if removed { let records=state.0.lock().map_err(|_| "storage lock poisoned")?.list(&target)?; let _ = app.emit("storage://changed", serde_json::json!({"portfolioId": target.portfolio_id, "records": records})); }
    Ok(removed)
}
#[tauri::command]
fn storage_export_bundle(state: tauri::State<'_, StorageState>, portfolio_id: String, portfolio_kind: PortfolioKind, app_id: String) -> Result<PortableBundle, String> {
    if app_id != store::APP_ID { return Err("app id mismatch".into()); }
    state.0.lock().map_err(|_| "storage lock poisoned")?.export(&scope(portfolio_id, portfolio_kind))
}
#[tauri::command]
fn storage_import_bundle(app: tauri::AppHandle, state: tauri::State<'_, StorageState>, portfolio_id: String, portfolio_kind: PortfolioKind, bundle: PortableBundle, mode: String, app_id: String) -> Result<usize, String> {
    if app_id != store::APP_ID { return Err("app id mismatch".into()); }
    let target=scope(portfolio_id,portfolio_kind);
    let mut store=state.0.lock().map_err(|_| "storage lock poisoned")?;
    let count=store.import(&target,bundle,&mode)?; let records=store.list(&target)?;
    let _=app.emit("storage://changed",serde_json::json!({"portfolioId":target.portfolio_id,"records":records})); Ok(count)
}
#[tauri::command]
fn storage_put_asset(state: tauri::State<'_, StorageState>, portfolio_id: String, portfolio_kind: PortfolioKind, media_type: String, bytes: Vec<u8>) -> Result<String, String> {
    state.0.lock().map_err(|_| "storage lock poisoned")?.put_asset(&scope(portfolio_id,portfolio_kind),&media_type,&bytes)
}
#[tauri::command]
fn storage_read_asset(state: tauri::State<'_, StorageState>, portfolio_id: String, portfolio_kind: PortfolioKind, handle: String) -> Result<Vec<u8>, String> {
    state.0.lock().map_err(|_| "storage lock poisoned")?.read_asset(&scope(portfolio_id,portfolio_kind),&handle)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let root=app.path().app_data_dir()?;
            let store=Store::open(&root.join("portfolio.sqlite3"),&root.join("owned-media"))
                .map_err(std::io::Error::other)?;
            app.manage(StorageState(Mutex::new(store)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![roundtrip_fixture, storage_list, storage_get, storage_upsert, storage_remove, storage_export_bundle, storage_import_bundle, storage_put_asset, storage_read_asset, export::showcase_save, export::showcase_share, export::showcase_cancel])
        .run(tauri::generate_context!())
        .expect("error while running Portfolio Studio");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> FixtureRoundTrip {
        FixtureRoundTrip {
            version: 1,
            fixture: PublicSnapshot {
                snapshot_version: 1,
                portfolio: PublicPortfolio {
                    title: "Field notes".into(), about: "Selected work".into(),
                    layout: LayoutId::Editorial, color_mode: ColorMode::Light,
                    accent: "#a84f38".into(), cover: None,
                },
                collections: vec![PublicCollection { id: "collection-1".into(), title: "Poems".into(), description: "Recent writing".into(), pieces: vec![PublicPiece {
                    id: "piece-1".into(), title: "Tide marks".into(), kind: MediaKind::Text,
                    description: "A short poem about the shore.".into(), position: 0, assets: vec![],
                }] }],
            },
        }
    }

    #[test]
    fn valid_fixture_round_trips() {
        let value = fixture();
        let encoded = serde_json::to_string(&value).unwrap();
        let decoded: FixtureRoundTrip = serde_json::from_str(&encoded).unwrap();
        assert_eq!(validate(decoded).unwrap(), value);
    }

    #[test]
    fn rejects_unknown_fields_and_private_paths() {
        let raw = r##"{"version":1,"fixture":{"snapshotVersion":1,"portfolio":{"title":"A","about":"","layout":"editorial","colorMode":"light","accent":"#a84f38","path":"/etc/passwd"},"collections":[]}}"##;
        assert!(serde_json::from_str::<FixtureRoundTrip>(raw).is_err());
        assert!(!valid_handle("/etc/passwd"));
    }

    #[test]
    fn rejects_bad_versions_and_handles() {
        let mut bad = fixture();
        bad.version = 2;
        assert!(validate(bad).is_err());
        let mut bad_handle = fixture();
        bad_handle.fixture.portfolio.cover = Some("asset:../../secret".into());
        assert!(validate(bad_handle).is_err());
    }
}
