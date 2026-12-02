use super::*;
use std::collections::HashSet;
use std::hash::{DefaultHasher, Hash, Hasher};

#[path = "agent_skills.rs"]
mod agent;

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Request {
    List,
    Detail {
        key: String,
    },
    Import {
        path: String,
        category: String,
        id: Option<String>,
    },
    Metadata {
        key: String,
        category: Option<String>,
        description: String,
    },
    Profile {
        client: String,
        path: String,
    },
    Toggle {
        key: String,
        enabled: bool,
        revision: String,
    },
    Backup {
        path: String,
        keys: Vec<String>,
    },
    Restore {
        path: String,
        commit: bool,
        revision: Option<String>,
    },
}

#[derive(Clone, Default, Deserialize, Serialize)]
struct Metadata {
    category: String,
    description: String,
    #[serde(default)]
    source: String,
    #[serde(default)]
    recovered: bool,
}

#[derive(Clone, Deserialize, Serialize)]
struct Version {
    version: String,
    date: i64,
}

#[derive(Deserialize, Serialize)]
struct BackupSkill {
    id: String,
    name: String,
    active: String,
    enabled: bool,
    #[serde(flatten)]
    metadata: Metadata,
    versions: Vec<Version>,
}

#[derive(Deserialize, Serialize)]
struct Archive {
    schema_version: u32,
    skills: Vec<BackupSkill>,
}

#[derive(Serialize)]
struct Row {
    key: String,
    id: Option<String>,
    name: String,
    path: PathBuf,
    active: String,
    description: String,
    category: String,
    source: String,
    recovered: bool,
    client: Option<String>,
    status: String,
    revision: String,
}

fn revision(value: impl Hash) -> String {
    let mut hash = DefaultHasher::new();
    value.hash(&mut hash);
    format!("{:016x}", hash.finish())
}

pub(super) fn schema(db: &Connection) -> Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS skill_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS skill_agent_profiles (client TEXT PRIMARY KEY, path TEXT NOT NULL);")
        .map_err(error)
}

pub(super) fn enrich_full_backup(db: &Connection, skills: &mut [Value]) -> Result<()> {
    schema(db)?;
    for item in skills {
        let id = item["id"].as_str().ok_or("技能记录缺少 ID")?;
        item["libraryMetadata"] = serde_json::to_value(metadata(db, id)?).map_err(error)?;
    }
    Ok(())
}

pub(super) fn restore_full_metadata(db: &Connection, id: &str, item: &Value) -> Result<()> {
    if let Some(value) = item.get("libraryMetadata") {
        let metadata: Metadata =
            serde_json::from_value(value.clone()).map_err(|_| "技能分类或简介格式无效")?;
        if !category(&metadata.category) {
            return Err("技能分类无效".into());
        }
        save_metadata(db, id, &metadata)?;
    }
    Ok(())
}

fn metadata(db: &Connection, key: &str) -> Result<Metadata> {
    let raw: Option<String> = db
        .query_row(
            "SELECT value FROM skill_metadata WHERE key = ?1",
            [key],
            |row| row.get(0),
        )
        .optional()
        .map_err(error)?;
    raw.map(|value| serde_json::from_str(&value).map_err(error))
        .unwrap_or_else(|| Ok(Metadata::default()))
}

fn save_metadata(db: &Connection, key: &str, metadata: &Metadata) -> Result<()> {
    db.execute("INSERT INTO skill_metadata VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, serde_json::to_string(metadata).map_err(error)?]).map_err(error)?;
    Ok(())
}

fn category(value: &str) -> bool {
    matches!(value, "" | "project" | "personal" | "external")
}

fn snapshot_key(value: &str) -> bool {
    matches!(value.len(), 32 | 36)
        && value
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() || byte == b'-')
        && uuid::Uuid::parse_str(value).is_ok()
}

fn han(value: char) -> bool {
    matches!(value, '\u{3400}'..='\u{9fff}')
}

fn frontmatter(content: &str, key: &str) -> String {
    let mut lines = content.trim_start_matches('\u{feff}').lines();
    if lines.next().map(str::trim) != Some("---") {
        return String::new();
    }
    let field = format!("{key}:");
    let mut lines = lines.take_while(|line| line.trim() != "---");
    let Some(value) = lines.find_map(|line| line.strip_prefix(&field)) else {
        return String::new();
    };
    let value = value.trim();
    if value.starts_with('>') || value.starts_with('|') {
        lines
            .take_while(|line| line.starts_with(' ') || line.starts_with('\t'))
            .map(str::trim)
            .collect::<Vec<_>>()
            .join(" ")
    } else {
        value.trim_matches(['"', '\'']).to_owned()
    }
}

fn description(content: &str, custom: &str) -> String {
    if !custom.is_empty() {
        return custom.into();
    }
    let original = frontmatter(content, "description");
    if original
        .chars()
        .find(|symbol| symbol.is_alphabetic())
        .is_some_and(han)
    {
        original
    } else {
        String::new()
    }
}

fn plain_dir(path: &Path) -> bool {
    fs::symlink_metadata(path)
        .is_ok_and(|meta| meta.is_dir() && meta.file_attributes() & 0x400 == 0)
}

fn project_root() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    exe.ancestors()
        .find(|root| root.join("app/backend/tauri.conf.json").is_file())
        .map(|root| root.join(".agents/skills"))
}

fn scan(
    db: &Connection,
    root: &Path,
    client: Option<&str>,
    settings: Option<&agent::Settings>,
    stamp: &str,
    available: bool,
    seen: &mut HashSet<String>,
    rows: &mut Vec<Row>,
) -> Result<()> {
    if !plain_dir(root) {
        return Ok(());
    }
    let entries = fs::read_dir(root).map_err(error)?;
    for entry in entries.flatten() {
        let component = entry.file_name().to_string_lossy().into_owned();
        if component.starts_with('.') || !plain_dir(&entry.path()) {
            continue;
        }
        let Ok(path) = dunce::canonicalize(entry.path()) else {
            continue;
        };
        let file = path.join("SKILL.md");
        let Ok(content) = file_text(&file) else {
            continue;
        };
        let key = format!(
            "{}:{}",
            client.unwrap_or("project"),
            path.to_string_lossy().to_lowercase()
        );
        if !seen.insert(key.clone()) {
            continue;
        }
        let meta = metadata(db, &key)?;
        let raw_name = frontmatter(&content, "name");
        let name = if raw_name.is_empty() {
            component.clone()
        } else {
            raw_name
        };
        let status = match client {
            None => String::new(),
            Some(_) if !available => "unsupported".into(),
            Some(_) => settings
                .map(|doc| doc.status(&name, &file))
                .unwrap_or_else(|| "unavailable".into()),
        };
        rows.push(Row {
            key,
            id: None,
            name,
            path,
            active: String::new(),
            description: description(&content, &meta.description),
            category: if client.is_none() {
                "project".into()
            } else {
                String::new()
            },
            source: String::new(),
            recovered: false,
            client: client.map(str::to_owned),
            status,
            revision: stamp.into(),
        });
    }
    Ok(())
}

fn rows(db: &Connection, data: &Path) -> Result<Vec<Row>> {
    let mut result = Vec::new();
    let mut seen = HashSet::new();
    if let Some(path) = project_root() {
        scan(db, &path, None, None, "", true, &mut seen, &mut result)?;
    }
    for item in skill_rows(db)? {
        let id = item["id"].as_str().ok_or("技能记录缺少 ID")?.to_owned();
        let active = item["active"]
            .as_str()
            .ok_or("技能记录缺少当前版本")?
            .to_owned();
        let meta = metadata(db, &id)?;
        let path = data.join("skills").join(&id).join(&active);
        let content = file_text(&path.join("SKILL.md")).unwrap_or_default();
        result.push(Row {
            key: id.clone(),
            id: Some(id),
            name: item["name"].as_str().unwrap_or("技能").into(),
            path,
            active,
            description: description(&content, &meta.description),
            category: meta.category,
            source: meta.source,
            recovered: meta.recovered,
            client: None,
            status: String::new(),
            revision: String::new(),
        });
    }
    for client in ["codex", "claude"] {
        let Some(profile) = agent::profile(db, client) else {
            continue;
        };
        let config = agent::config_path(&profile, client);
        let raw = agent::read_settings(&config);
        let stamp = raw
            .as_ref()
            .map(|raw| revision((&profile, raw)))
            .unwrap_or_default();
        let settings = raw
            .ok()
            .and_then(|raw| agent::Settings::parse(client, raw.as_deref()).ok());
        let available =
            plain_dir(&profile) && (client == "codex" || agent::claude_supports_toggle());
        scan(
            db,
            &profile.join("skills"),
            Some(client),
            settings.as_ref(),
            &stamp,
            available,
            &mut seen,
            &mut result,
        )?;
        if client == "codex" {
            if let Some(home) = agent::home() {
                scan(
                    db,
                    &home.join(".agents/skills"),
                    Some(client),
                    settings.as_ref(),
                    &stamp,
                    available,
                    &mut seen,
                    &mut result,
                )?;
            }
        }
    }
    result.sort_by_cached_key(|row| (row.name.to_lowercase(), row.key.clone()));
    Ok(result)
}

fn versions(db: &Connection, id: &str) -> Result<Vec<Version>> {
    let mut query = db
        .prepare(
            "SELECT version, date FROM skill_versions WHERE id = ?1 ORDER BY date DESC, rowid DESC",
        )
        .map_err(error)?;
    let result = query
        .query_map([id], |row| {
            Ok(Version {
                version: row.get(0)?,
                date: row.get(1)?,
            })
        })
        .map_err(error)?
        .collect::<rusqlite::Result<_>>()
        .map_err(error)?;
    Ok(result)
}

fn backup(db: &Connection, data: &Path, path: &str, keys: Vec<String>) -> Result<Value> {
    let target = local_path(path)?;
    if target.exists() || target.starts_with(data) {
        return Err("请选择应用数据目录之外的全新备份目录".into());
    }
    let available = rows(db, data)?;
    let keys: HashSet<_> = keys.into_iter().collect();
    let included: Vec<_> = available
        .into_iter()
        .filter(|row| keys.contains(&row.key))
        .collect();
    if included.is_empty() || included.len() != keys.len() {
        return Err("备份选择为空或已变化，请刷新后重试".into());
    }
    if included.iter().any(|row| target.starts_with(&row.path)) {
        return Err("备份目录须位于技能目录之外".into());
    }
    let parent = target.parent().ok_or("缺少目标父目录")?;
    let stage = tempfile::tempdir_in(parent).map_err(error)?;
    let archive = stage.path().join("archive");
    let store = archive.join("skills");
    fs::create_dir_all(&store).map_err(error)?;
    let mut bytes = 0;
    let mut entries = Vec::new();
    for row in included {
        let existing = row.id.as_deref();
        let id = existing
            .map(str::to_owned)
            .unwrap_or_else(|| uuid::Uuid::new_v4().simple().to_string());
        let active = existing
            .map(|_| row.active.clone())
            .unwrap_or_else(|| uuid::Uuid::new_v4().simple().to_string());
        let mut meta = metadata(db, &row.key)?;
        meta.category = row.category;
        meta.description = row.description;
        if existing.is_none() {
            meta.source = row.key;
        }
        let snapshots = if let Some(id) = existing {
            versions(db, id)?
        } else {
            vec![Version {
                version: active.clone(),
                date: crate::pipe::timestamp() as i64,
            }]
        };
        let folder = store.join(&id);
        fs::create_dir(&folder).map_err(error)?;
        for snapshot in &snapshots {
            let source = if existing.is_some() {
                row.path.with_file_name(&snapshot.version)
            } else {
                row.path.clone()
            };
            if !plain_dir(&source) {
                return Err("技能版本目录不可读取".into());
            }
            file_text(&source.join("SKILL.md"))?;
            copy_tree(&source, &folder.join(&snapshot.version), &mut bytes, 0)?;
        }
        let enabled = if existing.is_some() {
            db.query_row(
                "SELECT enabled FROM skills WHERE id = ?1",
                [&id],
                |record| record.get(0),
            )
            .map_err(error)?
        } else {
            true
        };
        entries.push(BackupSkill {
            id,
            name: row.name,
            active,
            enabled,
            metadata: meta,
            versions: snapshots,
        });
    }
    let count = entries.len();
    let json = serde_json::to_vec_pretty(&Archive {
        schema_version: 1,
        skills: entries,
    })
    .map_err(error)?;
    if json.len() > catalog::IMPORT_LIMIT {
        return Err("技能备份索引超过 4 MiB".into());
    }
    fs::write(archive.join("skill-backup.json"), json).map_err(error)?;
    fs::rename(archive, target).map_err(error)?;
    Ok(json!({ "count": count }))
}

fn verify_tree(path: &Path, bytes: &mut u64, depth: usize) -> Result<()> {
    if depth > 40 || !plain_dir(path) {
        return Err("技能备份目录无效".into());
    }
    for entry in fs::read_dir(path).map_err(error)? {
        let path = entry.map_err(error)?.path();
        let meta = fs::symlink_metadata(&path).map_err(error)?;
        if meta.file_attributes() & 0x400 != 0 {
            return Err("备份包含链接或目录联接".into());
        }
        if meta.is_dir() {
            verify_tree(&path, bytes, depth + 1)?;
        } else {
            *bytes = bytes.checked_add(meta.len()).ok_or("资料过大")?;
            if *bytes > COPY_LIMIT {
                return Err("备份超过 128 MiB".into());
            }
        }
    }
    Ok(())
}

fn restore(
    db: &mut Connection,
    data: &Path,
    path: &str,
    commit: bool,
    expected: Option<String>,
) -> Result<Value> {
    let source = local_path(path)?;
    let raw = read_json(&contained(&source, "skill-backup.json")?)?;
    let archive: Archive =
        serde_json::from_value(raw.clone()).map_err(|_| "技能备份索引格式无效")?;
    if archive.schema_version != 1 || !plain_dir(&source.join("skills")) {
        return Err("技能备份格式不受支持".into());
    }
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(error)?;
    let mut preview = Vec::new();
    let mut valid = Vec::new();
    let mut bytes = 0;
    let mut ids = HashSet::new();
    let mut origins = HashSet::new();
    for item in &archive.skills {
        let key = &item.id;
        let folder = source.join("skills").join(key);
        let source_key = &item.metadata.source;
        let mut snapshots = HashSet::new();
        let valid_paths = snapshot_key(key)
            && category(&item.metadata.category)
            && item
                .versions
                .iter()
                .any(|version| version.version == item.active)
            && item.versions.iter().all(|version| {
                snapshot_key(&version.version)
                    && snapshots.insert(&version.version)
                    && plain_dir(&folder.join(&version.version))
                    && file_text(&folder.join(&version.version).join("SKILL.md")).is_ok()
            });
        let duplicate = !ids.insert(key) || (!source_key.is_empty() && !origins.insert(source_key));
        let existing: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM skills WHERE id = ?1) OR
            EXISTS(SELECT 1 FROM skill_metadata WHERE json_extract(value, '$.recovered') = 1
                AND json_extract(value, '$.source') = ?2 AND ?2 <> '')",
                params![key, source_key],
                |row| row.get(0),
            )
            .map_err(error)?;
        let mut trial = bytes;
        let status = if !valid_paths || verify_tree(&folder, &mut trial, 0).is_err() {
            "invalid"
        } else if duplicate || existing || data.join("skills").join(key).exists() {
            "existing"
        } else {
            bytes = trial;
            valid.push((item, folder));
            "ready"
        };
        preview.push(json!({ "name": item.name, "status": status }));
    }
    let stamp = revision((
        &source,
        raw.to_string(),
        preview.iter().map(Value::to_string).collect::<Vec<_>>(),
    ));
    if !commit {
        return Ok(json!({ "items": preview, "revision": stamp }));
    }
    if expected.as_deref() != Some(&stamp) {
        return Err("恢复预览已变化，请重新预览".into());
    }
    let destination = data.join("skills");
    fs::create_dir_all(&destination).map_err(error)?;
    let mut written = Vec::new();
    let outcome = (|| -> Result<()> {
        for (item, folder) in valid {
            let target = destination.join(&item.id);
            fresh_copy(&folder, &target)?;
            written.push(target);
            tx.execute(
                "INSERT INTO skills (id, name, active, enabled) VALUES (?1, ?2, ?3, ?4)",
                params![item.id, item.name, item.active, item.enabled],
            )
            .map_err(error)?;
            for version in &item.versions {
                tx.execute(
                    "INSERT INTO skill_versions (id, version, date) VALUES (?1, ?2, ?3)",
                    params![item.id, version.version, version.date],
                )
                .map_err(error)?;
            }
            let mut meta = item.metadata.clone();
            meta.recovered = true;
            save_metadata(&tx, &item.id, &meta)?;
        }
        tx.commit().map_err(error)
    })();
    if let Err(failure) = outcome {
        for path in written {
            let _ = fs::remove_dir_all(path);
        }
        return Err(failure);
    }
    Ok(json!({ "count": written.len(), "items": preview }))
}

pub fn dispatch(db: &mut Connection, data: &Path, request: Request) -> Result<Value> {
    static WRITE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = if matches!(&request, Request::List | Request::Detail { .. }) {
        None
    } else {
        Some(WRITE.lock().unwrap_or_else(|error| error.into_inner()))
    };
    schema(db)?;
    match request {
        Request::List => Ok(
            json!({ "rows": rows(db, data)?, "codex": agent::profile(db, "codex"), "claude": agent::profile(db, "claude") }),
        ),
        Request::Profile { client, path } => {
            let path = local_path(&path)?;
            if !matches!(client.as_str(), "codex" | "claude")
                || !plain_dir(&path)
                || (!path.join("skills").is_dir() && !agent::config_path(&path, &client).is_file())
            {
                return Err("请选择包含客户端配置或 skills 目录的用户配置目录".into());
            }
            db.execute("INSERT INTO skill_agent_profiles VALUES (?1, ?2) ON CONFLICT(client) DO UPDATE SET path = excluded.path",
                params![client, path.to_string_lossy()]).map_err(error)?;
            Ok(Value::Null)
        }
        Request::Import {
            path,
            category: selected,
            id,
        } => {
            let source = local_path(&path)?;
            if !plain_dir(&source) || !matches!(selected.as_str(), "personal" | "external") {
                return Err("请选择实际技能目录和导入分类".into());
            }
            let key = format!("import:{}", source.to_string_lossy().to_lowercase());
            let existing: Option<String> = db
                .query_row(
                    "SELECT key FROM skill_metadata WHERE json_extract(value, '$.source') = ?1
                AND json_extract(value, '$.recovered') = 0",
                    [&key],
                    |row| row.get(0),
                )
                .optional()
                .map_err(error)?;
            if id.is_none() && existing.is_some() {
                return Err("该目录已导入，请打开现有技能并导入为新版本".into());
            }
            let result = save_skill(db, data, &source, id.clone())?;
            if id.is_none() {
                save_metadata(
                    db,
                    result["id"].as_str().ok_or("新技能缺少 ID")?,
                    &Metadata {
                        source: key,
                        category: selected,
                        ..Default::default()
                    },
                )?;
            }
            Ok(result)
        }
        Request::Backup { path, keys } => backup(db, data, &path, keys),
        Request::Restore {
            path,
            commit,
            revision,
        } => restore(db, data, &path, commit, revision),
        other => {
            let key = match &other {
                Request::Detail { key }
                | Request::Metadata { key, .. }
                | Request::Toggle { key, .. } => key,
                _ => unreachable!(),
            };
            let row = rows(db, data)?
                .into_iter()
                .find(|row| &row.key == key)
                .ok_or("技能已变化，请刷新列表")?;
            match other {
                Request::Detail { .. } => {
                    Ok(json!({ "content": file_text(&row.path.join("SKILL.md"))?,
                    "versions": row.id.as_deref().map(|id| versions(db, id)).transpose()?.unwrap_or_default() }))
                }
                Request::Metadata {
                    description,
                    category: selection,
                    ..
                } => {
                    let description = description.trim();
                    if description.chars().count() > 500
                        || (!description.is_empty() && !description.chars().any(han))
                    {
                        return Err("请填写 500 字以内的中文简介".into());
                    }
                    let mut old = metadata(db, &row.key)?;
                    if let Some(selection) = selection {
                        if row.id.is_none()
                            || row.category == "project"
                            || !matches!(selection.as_str(), "personal" | "external" | "")
                        {
                            return Err("此技能分类不可更改".into());
                        }
                        old.category = selection;
                    }
                    old.description = description.into();
                    save_metadata(db, &row.key, &old)?;
                    Ok(Value::Null)
                }
                Request::Toggle {
                    enabled,
                    revision: expected,
                    ..
                } => {
                    if matches!(row.status.as_str(), "unsupported" | "unavailable") {
                        return Err("此客户端技能开关当前不可用".into());
                    }
                    let client = row.client.ok_or("项目技能和技能库副本不绑定 Agent 开关")?;
                    let profile = agent::profile(db, &client).ok_or("客户端配置目录不可用")?;
                    let config = agent::config_path(&profile, &client);
                    let raw = agent::read_settings(&config)?;
                    if expected != revision((&profile, &raw)) {
                        return Err("客户端配置已变化，请刷新后重试".into());
                    }
                    let file = row.path.join("SKILL.md");
                    let settings = agent::Settings::parse(&client, raw.as_deref())?;
                    let updated = settings.update(&row.name, &file, enabled)?;
                    agent::write_settings(&config, raw.as_deref(), &updated)?;
                    Ok(Value::Null)
                }
                _ => unreachable!(),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skill_backup_restores_all_versions_and_chinese_metadata_without_duplicates() {
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("技能");
        let first = temp.path().join("first");
        let second = temp.path().join("second");
        let archive = temp.path().join("archive");
        fs::create_dir(&source).unwrap();
        fs::write(
            source.join("SKILL.md"),
            "---\nname: test-skill\ndescription: Test\n---\n第一版",
        )
        .unwrap();
        fs::write(source.join("reference.txt"), "参考资料").unwrap();
        let mut db = super::super::db(&first).unwrap();
        let imported = dispatch(
            &mut db,
            &first,
            Request::Import {
                path: source.to_string_lossy().into_owned(),
                category: "personal".into(),
                id: None,
            },
        )
        .unwrap();
        let id = imported["id"].as_str().unwrap().to_owned();
        fs::write(
            source.join("SKILL.md"),
            "---\nname: test-skill\n---\n第二版",
        )
        .unwrap();
        save_skill(&mut db, &first, &source, Some(id.clone())).unwrap();
        dispatch(
            &mut db,
            &first,
            Request::Metadata {
                key: id.clone(),
                category: None,
                description: "中文简介".into(),
            },
        )
        .unwrap();
        backup(&db, &first, &archive.to_string_lossy(), vec![id.clone()]).unwrap();
        let mut restored = super::super::db(&second).unwrap();
        schema(&restored).unwrap();
        let preview = restore(
            &mut restored,
            &second,
            &archive.to_string_lossy(),
            false,
            None,
        )
        .unwrap();
        assert_eq!(preview["items"][0]["status"], "ready");
        let result = restore(
            &mut restored,
            &second,
            &archive.to_string_lossy(),
            true,
            preview["revision"].as_str().map(str::to_owned),
        )
        .unwrap();
        assert_eq!(result["count"], 1);
        assert_eq!(versions(&restored, &id).unwrap().len(), 2);
        assert_eq!(metadata(&restored, &id).unwrap().description, "中文简介");
        let (_, active) = lookup_skill(&restored, &id).unwrap();
        assert_eq!(
            fs::read_to_string(
                second
                    .join("skills")
                    .join(&id)
                    .join(&active)
                    .join("reference.txt")
            )
            .unwrap(),
            "参考资料"
        );
        let preview = restore(
            &mut restored,
            &second,
            &archive.to_string_lossy(),
            false,
            None,
        )
        .unwrap();
        assert_eq!(preview["items"][0]["status"], "existing");
        fs::remove_file(
            archive
                .join("skills")
                .join(&id)
                .join(active)
                .join("SKILL.md"),
        )
        .unwrap();
        let preview = restore(
            &mut restored,
            &second,
            &archive.to_string_lossy(),
            false,
            None,
        )
        .unwrap();
        assert_eq!(preview["items"][0]["status"], "invalid");
    }
}
