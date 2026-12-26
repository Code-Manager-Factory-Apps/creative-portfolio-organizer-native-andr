use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{fs, path::{Path, PathBuf}};

pub const APP_ID: &str = "creative-portfolio-organizer";
pub const SCHEMA_VERSION: u32 = 1;
const MAX_RECORD_BYTES: usize = 8 * 1024 * 1024;
const MAX_BLOB_BYTES: usize = 128 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all="lowercase")]
pub enum PortfolioKind { Demo, Solo, Shared }
impl PortfolioKind { pub fn as_str(&self) -> &'static str { match self { Self::Demo=>"demo", Self::Solo=>"solo", Self::Shared=>"shared" } } }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all="camelCase")]
pub struct StoredRecord { pub id: String, pub updated_at: String, pub data: Value }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all="camelCase")]
pub struct PortableBundle { pub schema_version: u32, pub app_id: String, pub portfolio_id: String, pub portfolio_kind: PortfolioKind, pub exported_at: String, pub records: Vec<StoredRecord> }

#[derive(Debug, Clone)]
pub struct Scope { pub portfolio_id: String, pub portfolio_kind: PortfolioKind }
impl Scope {
    pub fn validate(&self) -> Result<(), String> {
        if self.portfolio_id.is_empty() || self.portfolio_id.len() > 200 || self.portfolio_id.bytes().any(|b| b == 0 || b == b'/' || b == b'\\') { return Err("invalid portfolio id".into()); }
        Ok(())
    }
}

pub struct Store { conn: Connection, blobs: PathBuf }
impl Store {
    pub fn open(db_path: &Path, blob_dir: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() { fs::create_dir_all(parent).map_err(err)?; }
        fs::create_dir_all(blob_dir).map_err(err)?;
        let mut conn = Connection::open(db_path).map_err(err)?;
        conn.pragma_update(None, "journal_mode", "WAL").map_err(err)?;
        conn.pragma_update(None, "synchronous", "FULL").map_err(err)?;
        conn.execute_batch("PRAGMA foreign_keys=ON;").map_err(err)?;
        let tx = conn.transaction().map_err(err)?;
        tx.execute_batch(include_str!("../../migrations/0001_storage.sql")).map_err(err)?;
        tx.commit().map_err(err)?;
        Ok(Self { conn, blobs: blob_dir.to_path_buf() })
    }
    fn ensure_scope(tx: &Transaction<'_>, scope: &Scope) -> Result<(), String> {
        scope.validate()?;
        tx.execute("INSERT OR IGNORE INTO portfolios(id,kind) VALUES(?1,?2)", params![scope.portfolio_id, scope.portfolio_kind.as_str()]).map_err(err)?;
        let kind: String = tx.query_row("SELECT kind FROM portfolios WHERE id=?1", [&scope.portfolio_id], |r| r.get(0)).map_err(err)?;
        if kind != scope.portfolio_kind.as_str() { return Err("portfolio kind cannot be changed".into()); }
        Ok(())
    }
    pub fn list(&self, scope: &Scope) -> Result<Vec<StoredRecord>, String> {
        let tx = self.conn.unchecked_transaction().map_err(err)?; Self::ensure_scope(&tx, scope)?;
        let mut stmt = tx.prepare("SELECT id,updated_at,data_json FROM records WHERE portfolio_id=?1 ORDER BY id").map_err(err)?;
        let rows = stmt.query_map([&scope.portfolio_id], |r| Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?))).map_err(err)?;
        let mut result = Vec::new(); for row in rows { let (id,updated_at,json)=row.map_err(err)?; result.push(StoredRecord{id,updated_at,data:serde_json::from_str(&json).map_err(err)?}); }
        drop(stmt); tx.commit().map_err(err)?; Ok(result)
    }
    pub fn get(&self, scope: &Scope, id: &str) -> Result<Option<StoredRecord>, String> {
        validate_id(id)?; let tx = self.conn.unchecked_transaction().map_err(err)?; Self::ensure_scope(&tx, scope)?;
        let raw: Option<(String,String)> = tx.query_row("SELECT updated_at,data_json FROM records WHERE portfolio_id=?1 AND id=?2", params![scope.portfolio_id,id], |r| Ok((r.get(0)?,r.get(1)?))).optional().map_err(err)?;
        tx.commit().map_err(err)?; raw.map(|(updated_at,json)| Ok(StoredRecord{id:id.into(),updated_at,data:serde_json::from_str(&json).map_err(err)?})).transpose()
    }
    pub fn upsert(&mut self, scope: &Scope, id: &str, data: Value) -> Result<StoredRecord, String> {
        validate_id(id)?; let json=serde_json::to_string(&data).map_err(err)?; if json.len()>MAX_RECORD_BYTES { return Err("record exceeds size limit".into()); }
        let updated_at=now(); let tx=self.conn.transaction().map_err(err)?; Self::ensure_scope(&tx,scope)?;
        tx.execute("INSERT INTO records(portfolio_id,id,updated_at,data_json) VALUES(?1,?2,?3,?4) ON CONFLICT(portfolio_id,id) DO UPDATE SET updated_at=excluded.updated_at,data_json=excluded.data_json",params![scope.portfolio_id,id,updated_at,json]).map_err(err)?;
        tx.execute("UPDATE portfolios SET revision=revision+1 WHERE id=?1",[&scope.portfolio_id]).map_err(err)?; tx.commit().map_err(err)?;
        Ok(StoredRecord{id:id.into(),updated_at,data})
    }
    pub fn remove(&mut self, scope: &Scope, id: &str) -> Result<bool, String> {
        validate_id(id)?; let tx=self.conn.transaction().map_err(err)?; Self::ensure_scope(&tx,scope)?;
        let changed=tx.execute("DELETE FROM records WHERE portfolio_id=?1 AND id=?2",params![scope.portfolio_id,id]).map_err(err)?>0;
        if changed { tx.execute("UPDATE portfolios SET revision=revision+1 WHERE id=?1",[&scope.portfolio_id]).map_err(err)?; } tx.commit().map_err(err)?; Ok(changed)
    }
    pub fn export(&self, scope: &Scope) -> Result<PortableBundle,String> { Ok(PortableBundle{schema_version:SCHEMA_VERSION,app_id:APP_ID.into(),portfolio_id:scope.portfolio_id.clone(),portfolio_kind:scope.portfolio_kind.clone(),exported_at:now(),records:self.list(scope)?}) }
    pub fn import(&mut self, scope: &Scope, bundle: PortableBundle, mode: &str) -> Result<usize,String> {
        if bundle.schema_version!=SCHEMA_VERSION { return Err("unsupported bundle schema version".into()); }
        if bundle.app_id!=APP_ID || bundle.portfolio_id!=scope.portfolio_id || bundle.portfolio_kind!=scope.portfolio_kind { return Err("bundle scope mismatch".into()); }
        if mode!="merge" && mode!="replace" { return Err("invalid import mode".into()); }
        if bundle.records.len()>100_000 { return Err("bundle record limit exceeded".into()); }
        let mut seen=std::collections::HashSet::new(); for r in &bundle.records { validate_id(&r.id)?; if !seen.insert(&r.id) || r.updated_at.len()>64 || serde_json::to_vec(&r.data).map_err(err)?.len()>MAX_RECORD_BYTES { return Err("invalid bundle record".into()); } }
        let tx=self.conn.transaction().map_err(err)?; Self::ensure_scope(&tx,scope)?;
        if mode=="replace" { tx.execute("DELETE FROM records WHERE portfolio_id=?1",[&scope.portfolio_id]).map_err(err)?; }
        for r in bundle.records { tx.execute("INSERT INTO records(portfolio_id,id,updated_at,data_json) VALUES(?1,?2,?3,?4) ON CONFLICT(portfolio_id,id) DO UPDATE SET updated_at=excluded.updated_at,data_json=excluded.data_json WHERE excluded.updated_at >= records.updated_at",params![scope.portfolio_id,r.id,r.updated_at,serde_json::to_string(&r.data).map_err(err)?]).map_err(err)?; }
        tx.execute("UPDATE portfolios SET revision=revision+1 WHERE id=?1",[&scope.portfolio_id]).map_err(err)?; tx.commit().map_err(err)?; Ok(self.list(scope)?.len())
    }
    pub fn put_asset(&mut self, scope: &Scope, media_type: &str, bytes: &[u8]) -> Result<String,String> {
        if bytes.is_empty() || bytes.len()>MAX_BLOB_BYTES || media_type.len()>200 { return Err("invalid asset size or media type".into()); }
        scope.validate()?; let hash=hex::encode(Sha256::digest(bytes)); let handle=format!("asset:{hash}");
        let path=self.blob_path(&hash)?;
        if !path.exists() {
            let mut nonce = [0u8; 16];
            getrandom::getrandom(&mut nonce).map_err(err)?;
            let temp = self.blobs.join(format!(".{hash}.part-{}", hex::encode(nonce)));
            let write_res = (|| -> Result<(), String> {
                use std::io::Write;
                let mut opts = fs::OpenOptions::new();
                opts.write(true).create_new(true);
                #[cfg(unix)]
                {
                    use std::os::unix::fs::OpenOptionsExt;
                    opts.mode(0o600);
                }
                let mut f = opts.open(&temp).map_err(err)?;
                f.write_all(bytes).map_err(err)?;
                f.sync_all().map_err(err)?;
                drop(f);
                fs::rename(&temp, &path).map_err(err)
            })();
            if write_res.is_err() {
                let _ = fs::remove_file(&temp);
            }
            write_res?;
        }
        let tx=self.conn.transaction().map_err(err)?; Self::ensure_scope(&tx,scope)?;
        tx.execute("INSERT OR IGNORE INTO assets(portfolio_id,handle,media_type,byte_length) VALUES(?1,?2,?3,?4)",params![scope.portfolio_id,handle,media_type,bytes.len() as i64]).map_err(err)?; tx.commit().map_err(err)?; Ok(handle)
    }
    pub fn read_asset(&self, scope: &Scope, handle: &str) -> Result<Vec<u8>,String> {
        let hash=valid_handle(handle)?; let exists: bool=self.conn.query_row("SELECT EXISTS(SELECT 1 FROM assets WHERE portfolio_id=?1 AND handle=?2)",params![scope.portfolio_id,handle],|r|r.get(0)).map_err(err)?;
        if !exists { return Err("asset not found in portfolio".into()); } let bytes=fs::read(self.blob_path(hash)?).map_err(err)?;
        if hex::encode(Sha256::digest(&bytes))!=hash { return Err("stored asset hash mismatch".into()); } Ok(bytes)
    }
    fn blob_path(&self, hash: &str) -> Result<PathBuf,String> { if hash.len()!=64 || !hash.bytes().all(|b|b.is_ascii_hexdigit()) {return Err("invalid asset hash".into());} Ok(self.blobs.join(hash)) }
}
fn validate_id(id:&str)->Result<(),String>{if id.is_empty()||id.len()>200||id.bytes().any(|b|b==0||b==b'/'||b==b'\\'){Err("invalid record id".into())}else{Ok(())}}
fn valid_handle(handle:&str)->Result<&str,String>{let hash=handle.strip_prefix("asset:").ok_or("invalid asset handle")?;if hash.len()!=64||!hash.bytes().all(|b|b.is_ascii_hexdigit()){return Err("invalid asset handle".into());}Ok(hash)}
fn now()->String{use std::time::{SystemTime,UNIX_EPOCH}; format!("{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis())}
fn err(e:impl std::fmt::Display)->String{e.to_string()}

#[cfg(test)]
mod tests {
    use super::*;
    fn root(label:&str)->PathBuf {
        let base = option_env!("CARGO_TARGET_TMPDIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target").join("test-tmp"));
        fs::create_dir_all(&base).unwrap();
        let mut nonce = [0u8; 16];
        getrandom::getrandom(&mut nonce).unwrap();
        let dir = base.join(format!("portfolio-store-{label}-{}", hex::encode(nonce)));
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder.create(&dir).unwrap();
        dir
    }
    fn scope()->Scope { Scope{portfolio_id:"solo-alpha".into(),portfolio_kind:PortfolioKind::Solo} }
    #[test]
    fn failed_write_and_restart_preserve_previous_record() {
        let root=root("restart"); let _=fs::remove_dir_all(&root);
        let db=root.join("db.sqlite"); let blobs=root.join("blobs");
        { let mut s=Store::open(&db,&blobs).unwrap(); s.upsert(&scope(),"item",serde_json::json!({"title":"Saved"})).unwrap();
          s.conn.execute_batch("CREATE TRIGGER reject_update BEFORE UPDATE ON records BEGIN SELECT RAISE(ABORT,'simulated write failure'); END;").unwrap();
          assert!(s.upsert(&scope(),"item",serde_json::json!({"title":"Rejected"})).is_err()); }
        let s=Store::open(&db,&blobs).unwrap(); assert_eq!(s.get(&scope(),"item").unwrap().unwrap().data["title"],"Saved");
        let _=fs::remove_dir_all(root);
    }
    #[test]
    fn owned_blob_survives_source_removal_and_is_portfolio_scoped() {
        let root=root("blob"); let _=fs::remove_dir_all(&root); fs::create_dir_all(&root).unwrap();
        let source=root.join("picked.png"); let contents=b"private image bytes"; fs::write(&source,contents).unwrap();
        let mut s=Store::open(&root.join("db.sqlite"),&root.join("owned")).unwrap();
        let handle=s.put_asset(&scope(),"image/png",&fs::read(&source).unwrap()).unwrap(); fs::remove_file(source).unwrap();
        assert_eq!(s.read_asset(&scope(),&handle).unwrap(),contents);
        let other=Scope{portfolio_id:"demo".into(),portfolio_kind:PortfolioKind::Demo}; assert!(s.read_asset(&other,&handle).is_err());
        let _=fs::remove_dir_all(root);
    }
    #[test]
    fn bundle_merge_replace_and_bad_version_are_scoped_and_atomic() {
        let root=root("bundle"); let _=fs::remove_dir_all(&root); let mut s=Store::open(&root.join("db.sqlite"),&root.join("blobs")).unwrap();
        s.upsert(&scope(),"a",serde_json::json!(1)).unwrap(); let mut b=s.export(&scope()).unwrap();
        b.records.push(StoredRecord{id:"b".into(),updated_at:"2999-01-01".into(),data:serde_json::json!(2)});
        assert_eq!(s.import(&scope(),b.clone(),"merge").unwrap(),2);
        b.schema_version=99; assert!(s.import(&scope(),b,"replace").is_err()); assert_eq!(s.list(&scope()).unwrap().len(),2);
        let _=fs::remove_dir_all(root);
    }
}
