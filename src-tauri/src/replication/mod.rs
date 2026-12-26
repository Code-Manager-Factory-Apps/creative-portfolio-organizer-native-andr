use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{fs, path::{Path, PathBuf}};

const MAX_OP_BYTES: usize = 1024 * 1024;
const MAX_BLOB_BYTES: u64 = 128 * 1024 * 1024;
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all="camelCase")]
pub struct Clock { pub counter: u64, pub device_id: String }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag="kind", rename_all="camelCase")]
pub enum Operation { Set { #[serde(rename="opId")] op_id:String, #[serde(rename="portfolioId")] portfolio_id:String, #[serde(rename="entityId")] entity_id:String, field:String, value:Value, clock:Clock }, Delete { #[serde(rename="opId")] op_id:String, #[serde(rename="portfolioId")] portfolio_id:String, #[serde(rename="entityId")] entity_id:String, clock:Clock } }
impl Operation { fn ids(&self)->(&str,&str,&str) { match self {Self::Set{op_id,portfolio_id,entity_id,..}|Self::Delete{op_id,portfolio_id,entity_id,..}=>(op_id,portfolio_id,entity_id)} } }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all="camelCase")]
pub struct Membership { pub revision:u64, pub owner_device_id:String, pub members:Vec<String>, pub revoked:Vec<String>, pub signature:String }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all="camelCase")]
pub struct Entity { pub id:String, pub fields:Value, pub clocks:Value, pub deleted:bool, pub conflicts:Value }

pub struct Journal { db:Connection }
impl Journal {
 pub fn open(path:&Path)->Result<Self,String>{ if let Some(p)=path.parent(){fs::create_dir_all(p).map_err(err)?;} let db=Connection::open(path).map_err(err)?; db.pragma_update(None,"journal_mode","WAL").map_err(err)?; db.pragma_update(None,"synchronous","FULL").map_err(err)?; db.execute_batch("CREATE TABLE IF NOT EXISTS operations(op_id TEXT PRIMARY KEY, portfolio_id TEXT NOT NULL, entity_id TEXT NOT NULL, body TEXT NOT NULL); CREATE INDEX IF NOT EXISTS operations_scope ON operations(portfolio_id,op_id); CREATE TABLE IF NOT EXISTS replica_entities(portfolio_id TEXT NOT NULL, entity_id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(portfolio_id,entity_id)); CREATE TABLE IF NOT EXISTS memberships(portfolio_id TEXT PRIMARY KEY, body TEXT NOT NULL);").map_err(err)?; Ok(Self{db}) }
 pub fn append(&mut self, op:&Operation)->Result<bool,String>{ let (id,portfolio,entity)=op.ids(); if id.is_empty()||id.len()>200||portfolio.is_empty()||portfolio.len()>200||entity.is_empty()||entity.len()>200{return Err("invalid operation identity".into());} let body=serde_json::to_string(op).map_err(err)?; if body.len()>MAX_OP_BYTES{return Err("operation too large".into());} let tx=self.db.transaction().map_err(err)?; let inserted=tx.execute("INSERT OR IGNORE INTO operations(op_id,portfolio_id,entity_id,body) VALUES(?1,?2,?3,?4)",params![id,portfolio,entity,body]).map_err(err)?; if inserted>0 {let mut entity_state:Entity=tx.query_row("SELECT body FROM replica_entities WHERE portfolio_id=?1 AND entity_id=?2",params![portfolio,entity],|r|r.get::<_,String>(0)).optional().map_err(err)?.map(|s|serde_json::from_str(&s).map_err(err)).transpose()?.unwrap_or(Entity{id:entity.into(),fields:Value::Object(Default::default()),clocks:Value::Object(Default::default()),deleted:false,conflicts:Value::Object(Default::default())}); apply(&mut entity_state,op); tx.execute("INSERT INTO replica_entities(portfolio_id,entity_id,body) VALUES(?1,?2,?3) ON CONFLICT(portfolio_id,entity_id) DO UPDATE SET body=excluded.body",params![portfolio,entity,serde_json::to_string(&entity_state).map_err(err)?]).map_err(err)?; } tx.commit().map_err(err)?; Ok(inserted>0) }
 pub fn missing(&self,portfolio:&str,known:&[String],limit:usize)->Result<Vec<Operation>,String>{let mut s=self.db.prepare("SELECT body FROM operations WHERE portfolio_id=?1 ORDER BY op_id").map_err(err)?;let rows=s.query_map([portfolio],|r|r.get::<_,String>(0)).map_err(err)?;let mut out=Vec::new();for row in rows{let body=row.map_err(err)?;let op:Operation=serde_json::from_str(&body).map_err(err)?;if !known.iter().any(|id|id==op.ids().0){out.push(op);if out.len()>=limit.min(10_000){break;}}}Ok(out)}
 pub fn entity(&self,portfolio:&str,id:&str)->Result<Option<Entity>,String>{self.db.query_row("SELECT body FROM replica_entities WHERE portfolio_id=?1 AND entity_id=?2",params![portfolio,id],|r|r.get::<_,String>(0)).optional().map_err(err)?.map(|s|serde_json::from_str(&s).map_err(err)).transpose()}
 pub fn update_membership(&mut self,portfolio:&str,incoming:Membership)->Result<Membership,String>{if incoming.revision==0||incoming.signature.is_empty()||incoming.owner_device_id.is_empty(){return Err("invalid membership".into());} let tx=self.db.transaction().map_err(err)?; let old:Option<Membership>=tx.query_row("SELECT body FROM memberships WHERE portfolio_id=?1",[portfolio],|r|r.get::<_,String>(0)).optional().map_err(err)?.map(|s|serde_json::from_str(&s).map_err(err)).transpose()?; let value=if let Some(mut old)=old {if old.owner_device_id!=incoming.owner_device_id{return Err("membership owner mismatch".into());} if incoming.revision>old.revision {old.revision=incoming.revision;old.signature=incoming.signature;old.revoked.extend(incoming.revoked);old.revoked.sort();old.revoked.dedup();old.members=incoming.members.into_iter().filter(|m|!old.revoked.contains(m)).collect();old.members.sort();old.members.dedup();} old} else {let mut v=incoming;v.revoked.sort();v.revoked.dedup();v.members.retain(|m|!v.revoked.contains(m));v.members.sort();v.members.dedup();v}; tx.execute("INSERT INTO memberships(portfolio_id,body) VALUES(?1,?2) ON CONFLICT(portfolio_id) DO UPDATE SET body=excluded.body",params![portfolio,serde_json::to_string(&value).map_err(err)?]).map_err(err)?;tx.commit().map_err(err)?;Ok(value)}
}
fn apply(e:&mut Entity,op:&Operation){if e.deleted{return} match op {Operation::Delete{..}=>{e.deleted=true;e.fields=Value::Object(Default::default());e.clocks=Value::Object(Default::default());e.conflicts=Value::Object(Default::default());},Operation::Set{field,value,clock,..}=>{let old=e.clocks.get(field).and_then(|v|serde_json::from_value::<Clock>(v.clone()).ok());if let Some(c)=old {if c>=*clock {if e.fields.get(field)!=Some(value){let arr=e.conflicts.get_mut(field).and_then(Value::as_array_mut);if let Some(a)=arr {if !a.contains(value){a.push(value.clone());}a.sort_by_key(|v|v.to_string());}else{let mut values=vec![e.fields.get(field).cloned().unwrap_or(Value::Null),value.clone()];values.sort_by_key(|v|v.to_string());e.conflicts[field]=Value::Array(values);}}return}} if let Some(previous)=e.fields.get(field).cloned(){if previous!=*value {let a=e.conflicts.as_object_mut().unwrap();let values=a.entry(field.clone()).or_insert_with(||Value::Array(vec![])).as_array_mut().unwrap();if !values.contains(&previous){values.push(previous);}values.sort_by_key(|v|v.to_string());}} e.fields[field]=value.clone();e.clocks[field]=serde_json::to_value(clock).unwrap_or(Value::Null);}}
}
fn err(e:impl std::fmt::Display)->String{e.to_string()}

fn validate_hash(hash: &str) -> Result<String, String> {
    if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("invalid blob hash".into());
    }
    Ok(hash.to_ascii_lowercase())
}

/// Resumable content-addressed transfer. Chunks are range written; completion verifies SHA-256 before atomic publish.
pub struct BlobReceiver { root:PathBuf }
impl BlobReceiver {
    pub fn new(root:&Path)->Result<Self,String>{fs::create_dir_all(root).map_err(err)?;Ok(Self{root:root.into()})}
    pub fn write_chunk(&self,hash:&str,total:u64,offset:u64,chunk:&[u8])->Result<bool,String>{
        let normalized = validate_hash(hash).map_err(|_| "invalid blob chunk".to_string())?;
        if total==0||total>MAX_BLOB_BYTES||offset>total||chunk.is_empty()||offset.saturating_add(chunk.len() as u64)>total{return Err("invalid blob chunk".into());}
        let part=self.root.join(format!("{normalized}.part"));
        let mut f=std::fs::OpenOptions::new().create(true).write(true).open(&part).map_err(err)?;
        use std::io::{Seek,SeekFrom,Write};
        f.seek(SeekFrom::Start(offset)).map_err(err)?;
        f.write_all(chunk).map_err(err)?;
        f.sync_all().map_err(err)?;
        let len=f.metadata().map_err(err)?.len();
        if len<total{return Ok(false)}
        drop(f);
        if len!=total{return Err("blob length mismatch".into());}
        let bytes=fs::read(&part).map_err(err)?;
        if hex::encode(Sha256::digest(&bytes))!=normalized{return Err("blob hash mismatch".into());}
        fs::rename(part,self.root.join(normalized)).map_err(err)?;
        Ok(true)
    }
    pub fn offset(&self,hash:&str)->Result<u64,String>{
        let normalized = validate_hash(hash)?;
        Ok(fs::metadata(self.root.join(format!("{normalized}.part"))).map(|m|m.len()).unwrap_or(0))
    }
    pub fn read_verified(&self,hash:&str)->Result<Vec<u8>,String>{
        let normalized = validate_hash(hash)?;
        let p=self.root.join(&normalized);
        let b=fs::read(p).map_err(err)?;
        if hex::encode(Sha256::digest(&b))!=normalized{return Err("blob hash mismatch".into());}
        Ok(b)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn root(name: &str) -> PathBuf {
        let base = option_env!("CARGO_TARGET_TMPDIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target").join("test-tmp"));
        fs::create_dir_all(&base).unwrap();
        let mut nonce = [0u8; 16];
        getrandom::getrandom(&mut nonce).unwrap();
        let dir = base.join(format!("tier2-{name}-{}", hex::encode(nonce)));
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder.create(&dir).unwrap();
        dir
    }
    fn set(id: &str, device: &str, n: u64, field: &str, value: &str) -> Operation {
        Operation::Set { op_id: id.into(), portfolio_id: "group".into(), entity_id: "piece".into(), field: field.into(), value: Value::String(value.into()), clock: Clock { counter: n, device_id: device.into() } }
    }
    #[test]
    fn journal_is_durable_idempotent_and_deletions_do_not_resurrect() {
        let root = root("journal"); let _ = fs::remove_dir_all(&root); let db = root.join("journal.sqlite");
        {
            let mut j = Journal::open(&db).unwrap();
            assert!(j.append(&set("a", "one", 1, "title", "draft")).unwrap());
            assert!(!j.append(&set("a", "one", 1, "title", "draft")).unwrap());
            j.append(&Operation::Delete { op_id: "d".into(), portfolio_id: "group".into(), entity_id: "piece".into(), clock: Clock { counter: 2, device_id: "one".into() } }).unwrap();
        }
        let mut j = Journal::open(&db).unwrap();
        j.append(&set("late", "two", 20, "title", "resurrect")).unwrap();
        let entity = j.entity("group", "piece").unwrap().unwrap();
        assert!(entity.deleted); assert_eq!(entity.fields, Value::Object(Default::default()));
        assert_eq!(j.missing("group", &["a".into()], 100).unwrap().len(), 2);
        let _ = fs::remove_dir_all(root);
    }
    #[test]
    fn blob_transfer_resumes_and_publishes_only_verified_content() {
        let root = root("blob"); let _ = fs::remove_dir_all(&root); let rx = BlobReceiver::new(&root).unwrap();
        let bytes = b"verified creative media"; let hash = hex::encode(Sha256::digest(bytes));
        assert!(!rx.write_chunk(&hash, bytes.len() as u64, 0, &bytes[..8]).unwrap());
        assert_eq!(rx.offset(&hash).unwrap(), 8);
        assert!(rx.write_chunk(&hash, bytes.len() as u64, 8, &bytes[8..]).unwrap());
        assert_eq!(rx.read_verified(&hash).unwrap(), bytes);
        let _ = fs::remove_dir_all(root);
    }
}
