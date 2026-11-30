use crate::{catalog, core::Result};
use rusqlite::{params, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    path::Path,
};

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    id: String,
    parent: Option<String>,
    name: String,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    id: String,
    parent: Option<String>,
    name: String,
    url: String,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Action {
    List,
    Save {
        revision: i64,
        folders: Vec<Folder>,
        bookmarks: Vec<Bookmark>,
    },
    Open {
        id: String,
    },
}

fn validate(folders: &[Folder], bookmarks: &[Bookmark]) -> Result<()> {
    let mut parents = HashMap::new();
    let mut names = HashSet::new();
    let mut ids = HashSet::new();
    for folder in folders {
        let name = folder.name.trim();
        if folder.id.is_empty() || name.is_empty() || !ids.insert(&folder.id) {
            return Err("文件夹名称或标识无效".into());
        }
        if !names.insert((&folder.parent, name.to_lowercase())) {
            return Err("同一文件夹下不能存在同名文件夹".into());
        }
        parents.insert(folder.id.as_str(), folder.parent.as_deref());
    }
    for folder in folders {
        let mut seen = HashSet::new();
        let mut current = Some(folder.id.as_str());
        while let Some(id) = current {
            if !seen.insert(id) {
                return Err("文件夹不能移入自身或子文件夹".into());
            }
            current = *parents.get(id).ok_or("所属文件夹不存在")?;
        }
    }
    for item in bookmarks {
        if item.id.is_empty() || !ids.insert(&item.id) || item.name.trim().is_empty() {
            return Err("书签名称或标识无效".into());
        }
        if item
            .parent
            .as_deref()
            .is_some_and(|id| !parents.contains_key(id))
        {
            return Err("所属文件夹不存在".into());
        }
        let url = reqwest::Url::parse(&item.url).map_err(catalog::error)?;
        if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
            return Err("书签网址必须为 HTTP 或 HTTPS 地址".into());
        }
    }
    Ok(())
}

pub fn restore_if_empty(data: &Path, value: &Value, commit: bool) -> Result<Value> {
    let folders: Vec<Folder> = serde_json::from_value(value["folders"].clone()).map_err(catalog::error)?;
    let bookmarks: Vec<Bookmark> = serde_json::from_value(value["bookmarks"].clone()).map_err(catalog::error)?;
    validate(&folders, &bookmarks)?;
    let current = dispatch(data, Action::List)?;
    let empty = current["folders"].as_array().is_some_and(Vec::is_empty)
        && current["bookmarks"].as_array().is_some_and(Vec::is_empty);
    let count = bookmarks.len();
    let folder_count = folders.len();
    if commit && empty {
        let revision = current["revision"].as_i64().ok_or("书签版本无效")?;
        dispatch(data, Action::Save { revision, folders, bookmarks })?;
    }
    Ok(json!({"folders": folder_count, "bookmarks": count, "status": if empty { "restore" } else { "skip_existing" }}))
}

pub fn dispatch(data: &Path, action: Action) -> Result<Value> {
    let mut db = catalog::connect(data)?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS bookmark_state (id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL, document TEXT NOT NULL);")
        .map_err(catalog::error)?;
    match action {
        Action::Open { id } => {
            use std::os::windows::process::CommandExt;
            let raw: String = db
                .query_row(
                    "SELECT document FROM bookmark_state WHERE id = 1",
                    [],
                    |row| row.get(0),
                )
                .map_err(catalog::error)?;
            let document: Value = serde_json::from_str(&raw).map_err(catalog::error)?;
            let bookmarks: Vec<Bookmark> =
                serde_json::from_value(document["bookmarks"].clone()).map_err(catalog::error)?;
            let item = bookmarks
                .iter()
                .find(|item| item.id == id)
                .ok_or("书签不存在")?;
            let url = reqwest::Url::parse(&item.url).map_err(catalog::error)?;
            if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
                return Err("书签网址无效".into());
            }
            let system = std::env::var_os("SystemRoot").ok_or("无法获取 Windows 系统目录")?;
            std::process::Command::new(Path::new(&system).join("System32").join("rundll32.exe"))
                .args(["url.dll,FileProtocolHandler", url.as_str()])
                .creation_flags(0x08000000)
                .spawn()
                .map_err(catalog::error)?;
            Ok(Value::Null)
        }
        Action::List => {
            let row: Option<(i64, String)> = db
                .query_row(
                    "SELECT revision, document FROM bookmark_state WHERE id = 1",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(catalog::error)?;
            match row {
                Some((revision, document)) => {
                    let mut value: Value =
                        serde_json::from_str(&document).map_err(catalog::error)?;
                    value["revision"] = json!(revision);
                    Ok(value)
                }
                None => Ok(json!({"revision": 0, "folders": [], "bookmarks": []})),
            }
        }
        Action::Save {
            revision,
            folders,
            bookmarks,
        } => {
            validate(&folders, &bookmarks)?;
            let document =
                serde_json::to_string(&json!({"folders": folders, "bookmarks": bookmarks}))
                    .map_err(catalog::error)?;
            if document.len() > catalog::IMPORT_LIMIT {
                return Err("书签数据超过 4 MiB".into());
            }
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(catalog::error)?;
            let previous: Option<(i64, String)> = tx
                .query_row(
                    "SELECT revision, document FROM bookmark_state WHERE id = 1",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(catalog::error)?;
            let current = previous.as_ref().map(|row| row.0).unwrap_or(0);
            if current != revision {
                return Err("书签已在其他窗口更改，请刷新后重试".into());
            }
            if let Some((_, raw)) = previous {
                let old: Value = serde_json::from_str(&raw).map_err(catalog::error)?;
                let old_folders: Vec<Folder> =
                    serde_json::from_value(old["folders"].clone()).map_err(catalog::error)?;
                let old_bookmarks: Vec<Bookmark> =
                    serde_json::from_value(old["bookmarks"].clone()).map_err(catalog::error)?;
                let remaining: HashSet<&str> =
                    folders.iter().map(|folder| folder.id.as_str()).collect();
                for folder in old_folders
                    .iter()
                    .filter(|folder| !remaining.contains(folder.id.as_str()))
                {
                    if old_folders
                        .iter()
                        .any(|child| child.parent.as_deref() == Some(&folder.id))
                        || old_bookmarks
                            .iter()
                            .any(|item| item.parent.as_deref() == Some(&folder.id))
                    {
                        return Err("请先移动或清空文件夹中的内容".into());
                    }
                }
            }
            tx.execute(
                "INSERT OR REPLACE INTO bookmark_state (id, revision, document) VALUES (1, ?1, ?2)",
                params![revision + 1, document],
            )
            .map_err(catalog::error)?;
            tx.commit().map_err(catalog::error)?;
            Ok(json!({"revision": revision + 1}))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(id: &str, parent: Option<&str>, name: &str) -> Folder {
        Folder {
            id: id.into(),
            parent: parent.map(str::to_owned),
            name: name.into(),
        }
    }

    #[test]
    fn backup_restore_preserves_existing_bookmarks() {
        let data = tempfile::tempdir().unwrap();
        let backup = json!({"folders": [folder("a", None, "备份")], "bookmarks": []});
        assert_eq!(restore_if_empty(data.path(), &backup, false).unwrap()["status"], "restore");
        restore_if_empty(data.path(), &backup, true).unwrap();
        let other = json!({"folders": [folder("b", None, "其他")], "bookmarks": []});
        assert_eq!(restore_if_empty(data.path(), &other, true).unwrap()["status"], "skip_existing");
        assert_eq!(dispatch(data.path(), Action::List).unwrap()["folders"][0]["name"], "备份");
    }

    #[test]
    fn rejects_cycles_duplicate_names_and_invalid_urls() {
        assert!(validate(
            &[folder("a", Some("b"), "甲"), folder("b", Some("a"), "乙")],
            &[]
        )
        .is_err());
        assert!(validate(&[folder("a", None, "工作"), folder("b", None, "工作")], &[]).is_err());
        let bookmark = Bookmark {
            id: "c".into(),
            parent: None,
            name: "测试".into(),
            url: "file:///C:/test".into(),
        };
        assert!(validate(&[], &[bookmark]).is_err());
    }

    #[test]
    fn concurrent_saves_do_not_overwrite_and_nonempty_folders_cannot_be_removed() {
        let data = tempfile::tempdir().unwrap();
        let parent = folder("a", None, "工作");
        let child = folder("b", Some("a"), "资料");
        dispatch(
            data.path(),
            Action::Save {
                revision: 0,
                folders: vec![parent.clone(), child.clone()],
                bookmarks: vec![],
            },
        )
        .unwrap();
        assert!(dispatch(
            data.path(),
            Action::Save {
                revision: 0,
                folders: vec![],
                bookmarks: vec![]
            }
        )
        .is_err());
        assert!(dispatch(
            data.path(),
            Action::Save {
                revision: 1,
                folders: vec![child],
                bookmarks: vec![]
            }
        )
        .is_err());
        assert!(dispatch(
            data.path(),
            Action::Save {
                revision: 1,
                folders: vec![],
                bookmarks: vec![]
            }
        )
        .is_err());
        assert_eq!(dispatch(data.path(), Action::List).unwrap()["revision"], 1);
    }
}
