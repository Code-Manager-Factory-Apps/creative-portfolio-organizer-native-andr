//! Narrow bridge for picker grants. Native picker integrations register streams here;
//! mobile content URIs are represented by an opener and are never converted to paths.
use std::{collections::HashMap, fs::File, io::Read, path::PathBuf, sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}}};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

type Opener = Arc<dyn Fn() -> std::io::Result<Box<dyn Read + Send>> + Send + Sync>;
#[derive(Clone)]
struct Grant { name: String, opener: Opener, revoked: bool }

#[derive(Default)]
pub struct GrantRegistry { grants: Mutex<HashMap<String, Grant>> }

pub struct DeviceFilesState { pub grants: GrantRegistry, cancellations: Mutex<HashMap<String, Arc<AtomicBool>>> }
impl Default for DeviceFilesState { fn default() -> Self { Self { grants: GrantRegistry::default(), cancellations: Mutex::new(HashMap::new()) } } }

#[derive(Serialize)]
pub struct BatchResult { pub results: Vec<crate::ingest::ItemResult> }
#[derive(Clone, Serialize)]
struct ItemCompleted<'a> { batch_id: &'a str, result: &'a crate::ingest::ItemResult }

#[tauri::command]
pub fn cancel_ingest(state: State<'_, DeviceFilesState>, batch_id: String) {
    if let Ok(cancellations) = state.cancellations.lock() { if let Some(flag) = cancellations.get(&batch_id) { flag.store(true, Ordering::Release); } }
}

#[tauri::command]
pub fn ingest_grants(app: AppHandle, state: State<'_, DeviceFilesState>, batch_id: String, grant_ids: Vec<String>) -> Result<BatchResult, String> {
    if !valid_id(&batch_id) || grant_ids.is_empty() || grant_ids.len() > 500 { return Err("invalid batch or file count".into()); }
    let root = app.path().app_data_dir().map_err(|_| "private storage unavailable")?;
    let cancelled = Arc::new(AtomicBool::new(false));
    {
        let mut active = state.cancellations.lock().map_err(|_| "ingest unavailable")?;
        if active.contains_key(&batch_id) { return Err("batch already active".into()); }
        active.insert(batch_id.clone(), cancelled.clone());
    }
    let progress = crate::ingest::EventProgress(app.clone());
    let mut results = Vec::with_capacity(grant_ids.len());
    for grant_id in grant_ids {
        match state.grants.open(&grant_id) {
            Ok((name, reader)) => results.push(crate::ingest::ingest_one(&grant_id, &name, reader, &root.join("staging"), &root.join("assets"), &cancelled, &progress)),
            Err(error) => results.push(crate::ingest::ItemResult::Failed { grant_id, error }),
        };
        // Emit the newly completed per-file result immediately while preserving the batch response.
        let completed = results.last().expect("result was just appended");
        let _ = app.emit("ingest://result", ItemCompleted { batch_id: &batch_id, result: completed });
    }
    if let Ok(mut cancellations) = state.cancellations.lock() { cancellations.remove(&batch_id); }
    Ok(BatchResult { results })
}

impl GrantRegistry {
    /// Register a path returned by the desktop picker. The caller must only pass picker output.
    pub fn register_path(&self, id: String, path: PathBuf) -> Result<(), String> {
        if !valid_id(&id) { return Err("invalid grant id".into()); }
        let name = path.file_name().and_then(|v| v.to_str()).ok_or("invalid file name")?.to_owned();
        let opener: Opener = Arc::new(move || Ok(Box::new(File::open(&path)?) as Box<dyn Read + Send>));
        self.insert(id, name, opener)
    }

    /// Expand a picker-approved directory into individual file grants. Symlinks and
    /// entries escaping the selected root are skipped; depth and file count are bounded.
    pub fn register_directory(&self, batch_id: &str, root: PathBuf) -> Result<Vec<String>, String> {
        if !valid_id(batch_id) { return Err("invalid grant id".into()); }
        let canonical_root = root.canonicalize().map_err(|_| "selected folder is unavailable")?;
        if !canonical_root.is_dir() { return Err("selected item is not a folder".into()); }
        let mut files = Vec::new();
        collect_files(&canonical_root, &canonical_root, 0, &mut files)?;
        let mut ids: Vec<String> = Vec::with_capacity(files.len());
        for (index, path) in files.into_iter().enumerate() {
            let id = format!("{}-{:04}", &batch_id[..batch_id.len().min(80)], index);
            if let Err(error) = self.register_path(id.clone(), path) {
                for registered in &ids { let _ = self.revoke(registered); }
                return Err(error);
            }
            ids.push(id);
        }
        Ok(ids)
    }

    /// Register a provider backed grant such as Android content:// or an iOS document URL.
    /// `open` must reopen the granted item as a stream and must not extend the OS grant.
    pub fn register_provider<F>(&self, id: String, display_name: String, open: F) -> Result<(), String>
    where F: Fn() -> std::io::Result<Box<dyn Read + Send>> + Send + Sync + 'static {
        if !valid_id(&id) || display_name.is_empty() || display_name.len() > 255 { return Err("invalid grant metadata".into()); }
        self.insert(id, display_name, Arc::new(open))
    }

    fn insert(&self, id: String, name: String, opener: Opener) -> Result<(), String> {
        let mut grants = self.grants.lock().map_err(|_| "grant registry unavailable")?;
        if grants.contains_key(&id) { return Err("grant id already exists".into()); }
        grants.insert(id, Grant { name, opener, revoked: false }); Ok(())
    }
    pub fn revoke(&self, id: &str) -> Result<(), String> {
        let mut grants = self.grants.lock().map_err(|_| "grant registry unavailable")?;
        let grant = grants.get_mut(id).ok_or("grant not found")?; grant.revoked = true; Ok(())
    }
    pub fn open(&self, id: &str) -> Result<(String, Box<dyn Read + Send>), String> {
        let grants = self.grants.lock().map_err(|_| "grant registry unavailable")?;
        let grant = grants.get(id).ok_or("grant not found or revoked")?;
        if grant.revoked { return Err("grant not found or revoked".into()); }
        let name = grant.name.clone(); let opener = grant.opener.clone(); drop(grants);
        Ok((name, opener().map_err(|_| "grant revoked or unavailable")?))
    }
}
fn valid_id(id: &str) -> bool { (16..=96).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') }

fn collect_files(root: &PathBuf, dir: &PathBuf, depth: usize, out: &mut Vec<PathBuf>) -> Result<(), String> {
    if depth > 32 { return Err("folder nesting exceeds 32 levels".into()); }
    for entry in std::fs::read_dir(dir).map_err(|_| "folder access was revoked or unavailable")? {
        let entry = entry.map_err(|_| "folder access was revoked or unavailable")?;
        let kind = entry.file_type().map_err(|_| "folder item is unavailable")?;
        if kind.is_symlink() { continue; }
        let path = entry.path();
        let canonical = path.canonicalize().map_err(|_| "folder item is unavailable")?;
        if !canonical.starts_with(root) { continue; }
        if kind.is_dir() { collect_files(root, &canonical, depth + 1, out)?; }
        else if kind.is_file() {
            if out.len() >= 500 { return Err("folder contains more than 500 files".into()); }
            out.push(canonical);
        }
    }
    Ok(())
}
