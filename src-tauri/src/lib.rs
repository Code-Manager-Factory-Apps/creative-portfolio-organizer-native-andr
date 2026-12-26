use serde::{Deserialize, Serialize};

pub mod ingest;
pub mod plugins;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(plugins::device_files::DeviceFilesState::default())
        .invoke_handler(tauri::generate_handler![roundtrip_fixture, plugins::device_files::ingest_grants, plugins::device_files::cancel_ingest])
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
