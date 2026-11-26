use crate::core::Result;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    os::windows::ffi::OsStrExt,
    path::{Component, Path, PathBuf, Prefix},
    process::Command,
    time::Duration,
};

#[path = "catalog_picker.rs"]
mod picker;

pub const IMPORT_LIMIT: usize = 4 * 1024 * 1024;
const STANDARD_DIRS: [&str; 4] = ["Apps", "Tools", "Projects", "Scripts"];

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    pub name: String,
    pub kind: String,
    pub location: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub favorite: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    id: String,
    #[serde(flatten)]
    draft: Draft,
    available: bool,
    managed: bool,
    last_opened: Option<i64>,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Action {
    List,
    PickPath { directory: bool, location: String },
    Save { id: Option<String>, draft: Draft },
    Remove { id: String },
    Move { id: String, direction: i8 },
    OpenFolder { id: String },
    SetRoot { path: String },
    CreateDirectories { path: String },
    Export,
    Import { document: Value, commit: bool },
}

pub fn error(error: impl std::fmt::Display) -> String {
    error.to_string()
}

pub fn connect(data: &Path) -> Result<Connection> {
    fs::create_dir_all(data).map_err(error)?;
    let mut connection = Connection::open(data.join("catalog.sqlite3")).map_err(error)?;
    connection
        .busy_timeout(Duration::from_secs(5))
        .map_err(error)?;
    connection
        .execute_batch("PRAGMA foreign_keys = ON;")
        .map_err(error)?;
    let version: u32 = connection
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(error)?;
    if version == 1 {
        return Ok(connection);
    }
    let tx = connection
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(error)?;
    let version: u32 = tx
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(error)?;
    if version > 1 {
        return Err("资源索引需要更新版本的ToolOrbit".into());
    }
    if version == 0 {
        tx.execute_batch(
            "CREATE TABLE entries (
                id TEXT PRIMARY KEY, bucket TEXT NOT NULL, location_key TEXT NOT NULL,
                draft TEXT NOT NULL, position INTEGER NOT NULL, last_opened INTEGER,
                UNIQUE (bucket, location_key)
             );
             CREATE TABLE catalog_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             PRAGMA user_version = 1;",
        )
        .map_err(error)?;
    }
    tx.commit().map_err(error)?;
    Ok(connection)
}

pub fn local_path(value: &str) -> Result<PathBuf> {
    let path = Path::new(value.trim());
    let mut components = path.components();
    let Some(Component::Prefix(prefix)) = components.next() else {
        return Err("请输入带盘符的本机绝对路径".into());
    };
    let (Prefix::Disk(_) | Prefix::VerbatimDisk(_)) = prefix.kind() else {
        return Err("请输入本机或外接磁盘上的路径".into());
    };
    if !path.is_absolute() || components.any(|part| part == Component::ParentDir) {
        return Err("请输入明确的绝对路径".into());
    }
    let drive = path.ancestors().last().unwrap_or(path);
    let drive: Vec<u16> = drive.as_os_str().encode_wide().chain(Some(0)).collect();
    // 4 是 Windows 的 DRIVE_REMOTE。拔出的外接盘仍允许保留登记。
    if unsafe { windows_sys::Win32::Storage::FileSystem::GetDriveTypeW(drive.as_ptr()) } == 4 {
        return Err("请使用本机或外接磁盘，暂不支持映射网络盘".into());
    }
    Ok(dunce::canonicalize(path).unwrap_or_else(|_| path.components().collect()))
}

fn normalize(mut draft: Draft) -> Result<(Draft, &'static str, String)> {
    draft.name = draft.name.trim().to_owned();
    draft.category = draft.category.trim().to_owned();
    draft.tags = draft
        .tags
        .into_iter()
        .map(|tag| tag.trim().to_owned())
        .filter(|tag| !tag.is_empty())
        .collect();
    draft.tags.sort();
    draft.tags.dedup();
    if draft.name.is_empty()
        || draft.name.len() > 240
        || draft.location.len() > 4096
        || draft.notes.len() > 8192
        || draft.category.len() > 240
        || draft.tags.len() > 32
        || draft.tags.iter().any(|tag| tag.len() > 120)
    {
        return Err("请填写名称，并缩短过长的路径、分类、标签或备注".into());
    }
    if draft.kind == "web" {
        let url = reqwest::Url::parse(draft.location.trim()).map_err(|_| "网址格式有误")?;
        if !matches!(url.scheme(), "http" | "https")
            || url.host().is_none()
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return Err("请输入 HTTP(S) 网址".into());
        }
        draft.location = url.to_string();
        return Ok((draft, "software", url.to_string()));
    }
    if !matches!(draft.kind.as_str(), "file" | "project" | "folder") {
        return Err("登记类型无效".into());
    }
    let path = local_path(&draft.location)?;
    let bucket = if draft.kind == "folder" {
        "folders"
    } else {
        "software"
    };
    if path.exists() && !matches_kind(&draft.kind, &path) {
        if draft.kind == "file" && path.is_dir() {
            return Err("请在路径下方扫描 EXE，或选择具体的程序或脚本文件".into());
        }
        return Err("路径类型与登记类型不符".into());
    }
    draft.location = path.to_string_lossy().into_owned();
    let key = draft.location.replace('/', "\\").to_lowercase();
    Ok((draft, bucket, key))
}

fn matches_kind(kind: &str, path: &Path) -> bool {
    match kind {
        "folder" | "project" => path.is_dir(),
        _ => path.is_file(),
    }
}

fn available(draft: &Draft) -> bool {
    draft.kind == "web" || matches_kind(&draft.kind, Path::new(&draft.location))
}

fn root(connection: &Connection) -> Result<Option<String>> {
    connection
        .query_row(
            "SELECT value FROM catalog_settings WHERE key = 'root'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(error)
}

pub fn workspace(data: &Path) -> Result<Option<String>> {
    root(&connect(data)?)
}

pub fn matching_id(connection: &Connection, draft: Draft) -> Result<Option<String>> {
    let (_, bucket, key) = normalize(draft)?;
    connection
        .query_row(
            "SELECT id FROM entries WHERE bucket = ?1 AND location_key = ?2",
            params![bucket, key],
            |row| row.get(0),
        )
        .optional()
        .map_err(error)
}

pub fn lookup(connection: &Connection, id: &str) -> Result<Draft> {
    let raw: String = connection
        .query_row("SELECT draft FROM entries WHERE id = ?1", [id], |row| {
            row.get(0)
        })
        .optional()
        .map_err(error)?
        .ok_or("登记记录已移除或不存在")?;
    serde_json::from_str(&raw).map_err(error)
}

fn list(connection: &Connection) -> Result<Vec<Entry>> {
    let root = root(connection)?.unwrap_or_default().to_lowercase();
    let mut query = connection
        .prepare("SELECT id, draft, last_opened FROM entries ORDER BY position")
        .map_err(error)?;
    let rows = query
        .query_map([], |row| {
            Ok((row.get(0)?, row.get::<_, String>(1)?, row.get(2)?))
        })
        .map_err(error)?;
    rows.map(|row| {
        let (id, raw, last_opened) = row.map_err(error)?;
        let draft: Draft = serde_json::from_str(&raw).map_err(error)?;
        let managed = draft.kind != "web"
            && !root.is_empty()
            && Path::new(&draft.location.to_lowercase()).starts_with(Path::new(&root));
        Ok(Entry {
            id,
            available: available(&draft),
            managed,
            draft,
            last_opened,
        })
    })
    .collect()
}

fn duplicate(connection: &Connection, id: Option<&str>, bucket: &str, key: &str) -> Result<bool> {
    connection.query_row(
        "SELECT EXISTS(SELECT 1 FROM entries WHERE bucket = ?1 AND location_key = ?2 AND id IS NOT ?3)",
        params![bucket, key, id], |row| row.get(0),
    ).map_err(error)
}

fn insert(connection: &Connection, draft: &Draft, bucket: &str, key: &str) -> Result<String> {
    let id = uuid::Uuid::new_v4().simple().to_string();
    let raw = serde_json::to_string(draft).map_err(error)?;
    connection
        .execute(
            "INSERT INTO entries (id, bucket, location_key, draft, position)
         VALUES (?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(position), 0) + 1 FROM entries))",
            params![id, bucket, key, raw],
        )
        .map_err(error)?;
    Ok(id)
}

fn import(connection: &mut Connection, document: Value, commit: bool) -> Result<Value> {
    if document["schemaVersion"].as_u64() != Some(1) {
        return Err("不支持的导入文件版本".into());
    }
    let records = document["entries"]
        .as_array()
        .ok_or("导入文件缺少 entries 列表")?;
    let tx = connection
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(error)?;
    let mut report = Vec::with_capacity(records.len());
    for record in records {
        let name = record["name"].as_str().unwrap_or("未命名记录");
        let parsed = serde_json::from_value::<Draft>(record.clone())
            .map_err(error)
            .and_then(normalize);
        match parsed {
            Ok((draft, bucket, key)) if duplicate(&tx, None, bucket, &key)? => {
                report.push(json!({ "name": draft.name, "status": "duplicate" }))
            }
            Ok((draft, bucket, key)) => {
                insert(&tx, &draft, bucket, &key)?;
                report.push(json!({ "name": draft.name, "status": if available(&draft) { "new" } else { "missing" } }));
            }
            Err(message) => {
                report.push(json!({ "name": name, "status": "invalid", "message": message }))
            }
        }
    }
    if commit {
        tx.commit().map_err(error)?;
    }
    Ok(json!(report))
}

pub fn dispatch(data: &Path, action: Action) -> Result<Value> {
    if let Action::PickPath { directory, location } = action {
        return picker::choose(directory, location).map(|path| json!(path));
    }
    let mut connection = connect(data)?;
    match action {
        Action::PickPath { .. } => unreachable!(),
        Action::List => {
            return Ok(json!({ "root": root(&connection)?, "entries": list(&connection)? }))
        }
        Action::Export => {
            return Ok(json!({
                "schemaVersion": 1,
                "entries": list(&connection)?.into_iter().map(|entry| entry.draft).collect::<Vec<_>>()
            }))
        }
        Action::Import { document, commit } => return import(&mut connection, document, commit),
        Action::Save { id, draft } => {
            let (draft, bucket, key) = normalize(draft)?;
            let tx = connection
                .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                .map_err(error)?;
            if duplicate(&tx, id.as_deref(), bucket, &key)? {
                return Err("该入口已登记".into());
            }
            let id = if let Some(id) = id {
                lookup(&tx, &id)?;
                tx.execute(
                    "UPDATE entries SET bucket = ?1, location_key = ?2, draft = ?3 WHERE id = ?4",
                    params![
                        bucket,
                        key,
                        serde_json::to_string(&draft).map_err(error)?,
                        id
                    ],
                )
                .map_err(error)?;
                id
            } else {
                insert(&tx, &draft, bucket, &key)?
            };
            tx.commit().map_err(error)?;
            return Ok(json!({ "id": id }));
        }
        Action::Remove { id } => {
            connection
                .execute("DELETE FROM entries WHERE id = ?1", [id])
                .map_err(error)?;
        }
        Action::Move { id, direction } => {
            let tx = connection
                .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                .map_err(error)?;
            let (bucket, position): (String, i64) = tx
                .query_row(
                    "SELECT bucket, position FROM entries WHERE id = ?1",
                    [&id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .map_err(error)?;
            let entries = list(&tx)?;
            let mut favorites = entries.iter().filter(|entry| {
                entry.draft.favorite && (entry.draft.kind == "folder") == (bucket == "folders")
            });
            if !favorites.clone().any(|entry| entry.id == id) || !matches!(direction, -1 | 1) {
                return Err("只能调整已收藏资源的顺序".into());
            }
            let neighbor = if direction < 0 {
                favorites.by_ref().take_while(|entry| entry.id != id).last()
            } else {
                favorites
                    .find(|entry| entry.id == id)
                    .and_then(|_| favorites.next())
            };
            if let Some(neighbor) = neighbor {
                let other: i64 = tx
                    .query_row(
                        "SELECT position FROM entries WHERE id = ?1",
                        [&neighbor.id],
                        |row| row.get(0),
                    )
                    .map_err(error)?;
                tx.execute(
                    "UPDATE entries SET position = ?1 WHERE id = ?2",
                    params![other, id],
                )
                .map_err(error)?;
                tx.execute(
                    "UPDATE entries SET position = ?1 WHERE id = ?2",
                    params![position, neighbor.id],
                )
                .map_err(error)?;
            }
            tx.commit().map_err(error)?;
        }
        Action::OpenFolder { id } => {
            let draft = lookup(&connection, &id)?;
            if draft.kind != "folder" || !Path::new(&draft.location).is_dir() {
                return Err("目录不可访问，请重新定位后再试".into());
            }
            Command::new("explorer.exe")
                .arg(&draft.location)
                .spawn()
                .map_err(error)?;
            connection
                .execute(
                    "UPDATE entries SET last_opened = unixepoch() WHERE id = ?1",
                    [id],
                )
                .map_err(error)?;
        }
        Action::SetRoot { path } => {
            let path = local_path(&path)?;
            if !path.is_dir() {
                return Err("请选择可访问的工作区目录".into());
            }
            connection
                .execute(
                    "INSERT OR REPLACE INTO catalog_settings VALUES ('root', ?1)",
                    [path.to_string_lossy().as_ref()],
                )
                .map_err(error)?;
        }
        Action::CreateDirectories { path } => {
            if root(&connection)?.as_deref() != Some(&path) || !Path::new(&path).is_dir() {
                return Err("工作区已变化或不可访问，请刷新设置".into());
            }
            for name in STANDARD_DIRS {
                let target = Path::new(&path).join(name);
                if !target.is_dir() {
                    match fs::create_dir(&target) {
                        Ok(()) => {}
                        Err(_) if target.is_dir() => {}
                        Err(failure) => {
                            return Err(format!("无法创建 {}：{failure}", target.display()))
                        }
                    }
                }
            }
        }
    }
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn import_preview_matches_commit_and_preserves_existing_records() {
        let data = tempfile::tempdir().unwrap();
        let path = data.path().join("离线目录").to_string_lossy().into_owned();
        let contents = json!({ "schemaVersion": 1, "entries": [
            { "name": "目录", "kind": "folder", "location": path, "favorite": true },
            { "name": "重复", "kind": "folder", "location": path.to_uppercase() },
            { "name": "无效", "kind": "web", "location": "file:///test" },
        ] });
        let call = |commit| {
            dispatch(
                data.path(),
                Action::Import {
                    document: contents.clone(),
                    commit,
                },
            )
            .unwrap()
        };
        let preview = call(false);
        assert_eq!(preview[0]["status"], "missing");
        assert_eq!(preview[1]["status"], "duplicate");
        assert_eq!(preview[2]["status"], "invalid");
        assert_eq!(list(&connect(data.path()).unwrap()).unwrap().len(), 0);
        assert_eq!(call(true), preview);
        assert_eq!(call(true)[0]["status"], "duplicate");
        assert_eq!(list(&connect(data.path()).unwrap()).unwrap().len(), 1);
    }
}
