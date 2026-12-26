//! Bounded, transactional intake for user-selected creative files.
//!
//! Picker code supplies already-granted streams through `device_files::GrantRegistry`.
//! This module never accepts an arbitrary path from the webview.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{fs::{self, OpenOptions}, io::{Read, Write}, path::Path, sync::atomic::{AtomicBool, Ordering}};
use tauri::Emitter;

pub const MAX_FILE_BYTES: u64 = 128 * 1024 * 1024;
const MAX_TEXT_BYTES: usize = 2 * 1024 * 1024;
const READ_CHUNK: usize = 64 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Kind { Image, Audio, Text, Markdown, Pdf }

#[derive(Debug, Clone, Serialize)]
pub struct Metadata {
    pub kind: Kind,
    pub mime: String,
    pub bytes: u64,
    pub sha256: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration_ms: Option<u64>,
    pub preview_text: Option<String>,
    pub thumbnail: Option<String>,
    pub playback: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub enum ItemResult {
    Imported { grant_id: String, asset_id: String, metadata: Metadata },
    Duplicate { grant_id: String, asset_id: String, sha256: String },
    Failed { grant_id: String, error: String },
    Cancelled { grant_id: String },
}

#[derive(Debug, Clone, Serialize)]
pub struct Progress {
    pub grant_id: String,
    pub bytes_read: u64,
    pub total_bytes: Option<u64>,
}

pub trait ProgressSink: Send + Sync {
    fn progress(&self, event: Progress);
}

pub struct EventProgress(pub tauri::AppHandle);
impl ProgressSink for EventProgress {
    fn progress(&self, event: Progress) { let _ = self.0.emit("ingest://progress", event); }
}

pub fn ingest_one<R: Read>(
    grant_id: &str,
    display_name: &str,
    mut reader: R,
    staging_dir: &Path,
    asset_dir: &Path,
    cancelled: &AtomicBool,
    progress: &dyn ProgressSink,
) -> ItemResult {
    let result = stage_validate_publish(grant_id, display_name, &mut reader, staging_dir, asset_dir, cancelled, progress);
    match result {
        Ok((asset_id, metadata, duplicate)) => if duplicate {
            ItemResult::Duplicate { grant_id: grant_id.to_owned(), asset_id, sha256: metadata.sha256 }
        } else {
            ItemResult::Imported { grant_id: grant_id.to_owned(), asset_id, metadata }
        },
        Err(IngestError::Cancelled) => ItemResult::Cancelled { grant_id: grant_id.to_owned() },
        Err(error) => ItemResult::Failed { grant_id: grant_id.to_owned(), error: error.to_string() },
    }
}

enum IngestError { Cancelled, Invalid(&'static str), Io(std::io::Error) }
impl From<std::io::Error> for IngestError { fn from(value: std::io::Error) -> Self { Self::Io(value) } }
impl std::fmt::Display for IngestError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self { Self::Cancelled => write!(f, "cancelled"), Self::Invalid(s) => write!(f, "{s}"), Self::Io(e) => write!(f, "I/O error: {e}") }
    }
}

fn stage_validate_publish<R: Read>(
    grant_id: &str, display_name: &str, reader: &mut R, staging_dir: &Path, asset_dir: &Path,
    cancelled: &AtomicBool, progress: &dyn ProgressSink,
) -> Result<(String, Metadata, bool), IngestError> {
    if cancelled.load(Ordering::Acquire) { return Err(IngestError::Cancelled); }
    fs::create_dir_all(staging_dir)?;
    fs::create_dir_all(asset_dir)?;
    let mut nonce_bytes = [0u8; 16];
    getrandom::getrandom(&mut nonce_bytes).map_err(|_| IngestError::Invalid("secure random unavailable"))?;
    let nonce = format!("stage-{}", hex::encode(nonce_bytes));
    let stage_path = staging_dir.join(nonce);
    let outcome = (|| {
        let mut output = OpenOptions::new().write(true).create_new(true).open(&stage_path)?;
        let mut hasher = Sha256::new();
        let mut prefix = Vec::with_capacity(32);
        let mut text_sample = Vec::new();
        let mut buffer = [0u8; READ_CHUNK];
        let mut count = 0u64;
        loop {
            if cancelled.load(Ordering::Acquire) { return Err(IngestError::Cancelled); }
            let read = reader.read(&mut buffer)?;
            if read == 0 { break; }
            count = count.checked_add(read as u64).ok_or(IngestError::Invalid("file is too large"))?;
            if count > MAX_FILE_BYTES { return Err(IngestError::Invalid("file exceeds 128 MiB limit")); }
            if prefix.len() < 32 { prefix.extend_from_slice(&buffer[..read.min(32 - prefix.len())]); }
            if text_sample.len() < MAX_TEXT_BYTES { text_sample.extend_from_slice(&buffer[..read.min(MAX_TEXT_BYTES - text_sample.len())]); }
            hasher.update(&buffer[..read]);
            output.write_all(&buffer[..read])?;
            progress.progress(Progress { grant_id: grant_id.to_owned(), bytes_read: count, total_bytes: None });
        }
        output.sync_all()?;
        if count == 0 { return Err(IngestError::Invalid("empty file")); }
        let sha256 = format!("{:x}", hasher.finalize());
        let kind = classify(display_name, &prefix, &text_sample)?;
        let (mime, width, height, preview_text, playback) = metadata_for(&kind, &prefix, &text_sample, count);
        let metadata = Metadata { kind, mime, bytes: count, sha256: sha256.clone(), width, height, duration_ms: None,
            preview_text, thumbnail: None, playback };
        let asset_id = format!("asset:{}", sha256);
        let destination = asset_dir.join(&sha256);
        if destination.exists() { return Ok((asset_id, metadata, true)); }
        // Rename is atomic within the private app data volume. A failed validation leaves no published record.
        fs::rename(&stage_path, destination)?;
        Ok((asset_id, metadata, false))
    })();
    let _ = fs::remove_file(&stage_path);
    outcome
}

fn classify(name: &str, prefix: &[u8], text: &[u8]) -> Result<Kind, IngestError> {
    let ext = Path::new(name).extension().and_then(|v| v.to_str()).unwrap_or("").to_ascii_lowercase();
    if prefix.starts_with(b"%PDF-") && ext == "pdf" { return Ok(Kind::Pdf); }
    if (prefix.starts_with(b"\x89PNG\r\n\x1a\n") || prefix.starts_with(&[0xff, 0xd8, 0xff]) || prefix.starts_with(b"GIF87a") || prefix.starts_with(b"GIF89a") || prefix.starts_with(b"RIFF") && prefix.get(8..12) == Some(b"WEBP")) && matches!(ext.as_str(), "png"|"jpg"|"jpeg"|"gif"|"webp") { return Ok(Kind::Image); }
    if (prefix.starts_with(b"ID3") || prefix.starts_with(b"OggS") || prefix.starts_with(b"fLaC") || prefix.starts_with(b"RIFF") && prefix.get(8..12) == Some(b"WAVE") || prefix.get(4..8) == Some(b"ftyp")) && matches!(ext.as_str(), "mp3"|"wav"|"ogg"|"flac"|"m4a"|"mp4"|"aac") { return Ok(Kind::Audio); }
    if matches!(ext.as_str(), "txt"|"md"|"markdown") && std::str::from_utf8(text).is_ok() {
        return Ok(if ext == "txt" { Kind::Text } else { Kind::Markdown });
    }
    Err(IngestError::Invalid("file type or signature is unsupported or malformed"))
}

fn metadata_for(kind: &Kind, prefix: &[u8], text: &[u8], _count: u64) -> (String, Option<u32>, Option<u32>, Option<String>, Option<String>) {
    match kind {
        Kind::Image => {
            let (w,h) = image_dimensions(prefix);
            let mime = if prefix.starts_with(b"\x89PNG") { "image/png" } else if prefix.starts_with(b"GIF") { "image/gif" } else if prefix.starts_with(b"RIFF") { "image/webp" } else { "image/jpeg" };
            (mime.into(), w, h, None, None)
        }
        Kind::Audio => {
            let mime = if prefix.starts_with(b"ID3") { "audio/mpeg" } else if prefix.starts_with(b"OggS") { "audio/ogg" } else if prefix.starts_with(b"fLaC") { "audio/flac" } else if prefix.starts_with(b"RIFF") { "audio/wav" } else { "audio/mp4" };
            (mime.into(), None, None, None, Some("original".into()))
        }
        Kind::Pdf => ("application/pdf".into(), None, None, Some("PDF document".into()), None),
        Kind::Text | Kind::Markdown => {
            let clean: String = String::from_utf8_lossy(text).chars().filter(|c| !c.is_control() || *c == '\n' || *c == '\t').take(4000).collect();
            (if matches!(kind, Kind::Markdown) { "text/markdown" } else { "text/plain" }.into(), None, None, Some(clean), None)
        }
    }
}

fn image_dimensions(b: &[u8]) -> (Option<u32>, Option<u32>) {
    if b.starts_with(b"\x89PNG\r\n\x1a\n") && b.len() >= 24 { return (Some(u32::from_be_bytes(b[16..20].try_into().unwrap())), Some(u32::from_be_bytes(b[20..24].try_into().unwrap()))); }
    if (b.starts_with(b"GIF87a") || b.starts_with(b"GIF89a")) && b.len() >= 10 { return (Some(u16::from_le_bytes([b[6],b[7]]) as u32), Some(u16::from_le_bytes([b[8],b[9]]) as u32)); }
    if b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP") && b.len() >= 30 && b.get(12..16) == Some(b"VP8X") { return (Some(1 + b[24] as u32 + ((b[25] as u32)<<8) + ((b[26] as u32)<<16)), Some(1 + b[27] as u32 + ((b[28] as u32)<<8) + ((b[29] as u32)<<16))); }
    (None, None)
}
