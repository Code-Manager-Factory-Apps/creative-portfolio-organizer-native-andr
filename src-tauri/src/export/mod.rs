use std::{fs, path::PathBuf, time::{SystemTime, UNIX_EPOCH}};
use tauri::{AppHandle, Manager};

const MAX_EXPORT_BYTES: usize = 100 * 1024 * 1024;
const MAX_NAME_BYTES: usize = 120;

fn validate_name(name: &str) -> Result<&str, String> {
    if name.is_empty() || name.len() > MAX_NAME_BYTES || name.contains('/') || name.contains('\\') || name.contains('\0') || name == "." || name == ".." {
        return Err("invalid showcase filename".into());
    }
    let stem = name.strip_suffix(".html").unwrap_or(name);
    if stem.trim().is_empty() { return Err("invalid showcase filename".into()); }
    Ok(name)
}
fn collect(chunks: Vec<Vec<u8>>) -> Result<Vec<u8>, String> {
    let size: usize = chunks.iter().map(Vec::len).sum();
    if size == 0 || size > MAX_EXPORT_BYTES { return Err("showcase is empty or exceeds the 100 MB limit".into()); }
    let mut output = Vec::with_capacity(size);
    for chunk in chunks {
        if chunk.len() > 64 * 1024 { return Err("invalid export chunk size".into()); }
        output.extend_from_slice(&chunk);
    }
    if !output.starts_with(b"<!doctype html>") && !output.starts_with(b"<!DOCTYPE html>") { return Err("invalid showcase document".into()); }
    Ok(output)
}
fn write_atomic(path: &PathBuf, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("invalid export destination")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    let temp = parent.join(format!(".showcase-{}-{nonce}.part", std::process::id()));
    let result = (|| { fs::write(&temp, bytes).map_err(|e| e.to_string())?; fs::rename(&temp, path).map_err(|e| e.to_string()) })();
    if result.is_err() { let _ = fs::remove_file(temp); }
    result
}

#[tauri::command]
pub fn showcase_save(app: AppHandle, name: String, chunks: Vec<Vec<u8>>) -> Result<String, String> {
    let name = validate_name(&name)?;
    let bytes = collect(chunks)?;
    let root = app.path().document_dir().or_else(|_| app.path().app_data_dir()).map_err(|e| e.to_string())?.join("Portfolio Studio");
    let path = root.join(name);
    write_atomic(&path, &bytes)?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn showcase_share(app: AppHandle, name: String, chunks: Vec<Vec<u8>>) -> Result<String, String> {
    let name = validate_name(&name)?;
    let bytes = collect(chunks)?;
    let root = app.path().cache_dir().map_err(|e| e.to_string())?.join("portfolio-share");
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    // Remove abandoned share payloads before creating a new share item.
    if let Ok(entries) = fs::read_dir(&root) { for entry in entries.flatten() { let _ = fs::remove_file(entry.path()); } }
    let path = root.join(name);
    write_atomic(&path, &bytes)?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn showcase_cancel(app: AppHandle) -> Result<(), String> {
    let root = app.path().cache_dir().map_err(|e| e.to_string())?.join("portfolio-share");
    if root.exists() { fs::remove_dir_all(root).map_err(|e| e.to_string())?; }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn rejects_traversal_and_large_or_non_html_payloads() {
        assert!(validate_name("../bad.html").is_err());
        assert!(validate_name("ok.html").is_ok());
        assert!(collect(vec![b"not html".to_vec()]).is_err());
        assert!(collect(vec![vec![0; MAX_EXPORT_BYTES + 1]]).is_err());
    }
    #[test] fn writes_complete_file_atomically() {
        let root = std::env::temp_dir().join(format!("showcase-export-{}", std::process::id()));
        let path = root.join("portfolio.html");
        write_atomic(&path, b"<!doctype html><html></html>").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"<!doctype html><html></html>");
        let _ = fs::remove_dir_all(root);
    }
}
