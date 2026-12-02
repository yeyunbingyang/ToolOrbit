use crate::{
    catalog::{self, error, local_path},
    core::Result,
    runner,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    os::windows::{ffi::OsStrExt, fs::MetadataExt},
    path::{Component, Path, PathBuf},
};
use windows_sys::Win32::Security::Credentials::{
    CredDeleteW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
};

const COPY_LIMIT: u64 = 128 * 1024 * 1024;
pub const BUILTIN_ID: &str = "baidu-pan-transfers";
#[path = "plugin_config.rs"]
pub mod config;
#[path = "skill_library.rs"]
mod skill_library;

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Action {
    SkillLibrary { request: skill_library::Request },
    Skills,
    ImportSkill {
        path: String,
        id: Option<String>,
    },
    ReadSkill {
        id: String,
    },
    RestoreSkill {
        id: String,
        version: String,
    },
    ExportSkill {
        id: String,
        path: String,
    },
    SetSkill {
        id: String,
        enabled: bool,
    },
    Plugins,
    InspectPlugin {
        path: String,
    },
    RegisterPlugin {
        path: String,
        confirmed: Manifest,
    },
    InspectProject {
        path: String,
    },
    SaveProject {
        path: String,
        manifest: Manifest,
    },
    ExportManifest {
        id: String,
    },
    OpenPluginFolder {
        id: String,
    },
    PluginLayout,
    SetPluginMetadata {
        id: String,
        category: String,
        tags: Vec<String>,
        favorite: bool,
    },
    SetPluginView {
        view: String,
    },
    MovePlugin {
        id: String,
        before: Option<String>,
    },
    PrepareBuiltin {
        id: String,
    },
    RemovePlugin {
        id: String,
    },
    ScanPlugins,
    ReadPluginConfig {
        path: String,
    },
    SavePluginConfig {
        path: String,
        manifest: Manifest,
        expected: Option<String>,
    },
    PluginRequirements {
        id: String,
    },
    PrepareBaidu {
        project: String,
    },
    Terminal {
        request: crate::terminal::Request,
    },
    Credentials,
    SaveCredential {
        name: String,
        secret: String,
    },
    RemoveCredential {
        name: String,
    },
    Backup {
        path: String,
    },
    Restore {
        path: String,
        commit: bool,
    },
}

#[derive(Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    schema_version: u32,
    pub id: String,
    pub name: String,
    version: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default, skip_serializing_if = "ManifestEntry::empty")]
    pub entry: ManifestEntry,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub(crate) actions: std::collections::BTreeMap<String, ManifestEntry>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    requirements: Vec<String>,
    #[serde(default)]
    pub web: Option<WebEntry>,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    capabilities: Vec<String>,
    #[serde(default)]
    skills: Vec<String>,
}

#[derive(Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebEntry {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub port: Option<u16>,
    pub open_path: String,
    pub health_path: String,
}

#[derive(Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestEntry {
    pub kind: String,
    path: String,
    #[serde(default)]
    working_directory: String,
    #[serde(default)]
    runtime: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub parameters: Vec<LaunchParameter>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    execution: String,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct LaunchParameter {
    pub id: String,
    pub label: String,
    pub flag: String,
    pub choices: Vec<ParameterChoice>,
    pub default: String,
    #[serde(default)]
    pub advanced: bool,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct ParameterChoice {
    pub value: String,
    pub label: String,
}

impl ManifestEntry {
    fn empty(&self) -> bool {
        self.kind.is_empty()
    }
}

#[derive(Serialize)]
pub struct Plugin {
    pub manifest: Manifest,
    pub location: String,
    pub entry: String,
    pub directory: String,
    pub runtime: String,
}

fn db(data: &Path) -> Result<Connection> {
    let db = catalog::connect(data)?;
    ensure_schema(&db)?;
    Ok(db)
}

fn ensure_schema(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS skills (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, active TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1
         );
         CREATE TABLE IF NOT EXISTS skill_versions (
            id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE, version TEXT NOT NULL,
            date INTEGER NOT NULL DEFAULT (unixepoch()), PRIMARY KEY (id, version)
         );
         CREATE TABLE IF NOT EXISTS plugin_paths (id TEXT PRIMARY KEY, path TEXT COLLATE NOCASE NOT NULL UNIQUE);
         CREATE TABLE IF NOT EXISTS plugin_manifests (id TEXT PRIMARY KEY REFERENCES plugin_paths(id) ON DELETE CASCADE, manifest TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS plugin_layout (key TEXT PRIMARY KEY, value TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS credential_refs (name TEXT PRIMARY KEY);"
    ).map_err(error)
}

fn valid_key(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 100
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b".-_".contains(&byte))
        && !id.ends_with('.')
        && !matches!(
            id.split('.')
                .next()
                .unwrap_or_default()
                .to_ascii_lowercase()
                .as_str(),
            "con"
                | "prn"
                | "aux"
                | "nul"
                | "com1"
                | "com2"
                | "com3"
                | "com4"
                | "com5"
                | "com6"
                | "com7"
                | "com8"
                | "com9"
                | "lpt1"
                | "lpt2"
                | "lpt3"
                | "lpt4"
                | "lpt5"
                | "lpt6"
                | "lpt7"
                | "lpt8"
                | "lpt9"
        )
}

fn contained(base: &Path, relative: &str) -> Result<PathBuf> {
    let mut path = base.to_owned();
    for component in Path::new(relative).components() {
        match component {
            Component::Normal(part) => path.push(part),
            Component::CurDir => {}
            _ => return Err("插件入口须位于插件目录内".into()),
        }
    }
    let path = dunce::canonicalize(path).map_err(error)?;
    if !path.starts_with(base) {
        return Err("插件入口指向插件目录之外".into());
    }
    Ok(path)
}

fn plugin_icon(path: &Path) -> Option<String> {
    const LIMIT: u64 = 256 * 1024;
    let root = dunce::canonicalize(path).ok()?;
    for (name, mime) in [
        ("icon.svg", "image/svg+xml"),
        ("icon.png", "image/png"),
        ("icon.ico", "image/x-icon"),
    ] {
        let Ok(path) = contained(&root, name) else { continue };
        let Ok(meta) = fs::metadata(&path) else { continue };
        if !meta.is_file() || meta.len() == 0 || meta.len() > LIMIT {
            continue;
        }
        let Ok(file) = fs::File::open(path) else { continue };
        let mut bytes = Vec::new();
        if file.take(LIMIT + 1).read_to_end(&mut bytes).is_ok()
            && !bytes.is_empty()
            && bytes.len() as u64 <= LIMIT
        {
            return Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)));
        }
    }
    None
}

fn attach_plugin_icon(row: &mut Value) {
    if let Some(icon) = row["path"].as_str().and_then(|path| plugin_icon(Path::new(path))) {
        row["iconData"] = json!(icon);
    }
}

fn read_json(path: &Path) -> Result<Value> {
    if fs::metadata(path).map_err(error)?.len() > catalog::IMPORT_LIMIT as u64 {
        return Err("文件超过 4 MiB".into());
    }
    serde_json::from_slice(&fs::read(path).map_err(error)?).map_err(error)
}

fn inspect_plugin(path: &str) -> Result<Plugin> {
    let path = local_path(path)?;
    let manifest: Manifest =
        serde_json::from_value(read_json(&contained(&path, "manifest.json")?)?).map_err(error)?;
    validate_plugin(path, manifest)
}

fn validate_plugin(path: PathBuf, manifest: Manifest) -> Result<Plugin> {
    let builtin = builtin_at(&path)?;
    if !matches!(manifest.schema_version, 1 | 2)
        || !valid_key(&manifest.id)
        || manifest.id != manifest.id.to_ascii_lowercase()
        || (reserved(&manifest.id) && builtin != Some(manifest.id.as_str()))
        || manifest.name.trim().is_empty()
        || manifest.version.trim().is_empty()
    {
        return Err("插件 Manifest 版本、ID 或名称无效".into());
    }
    config::validate_actions(&path, &manifest)?;
    let start = config::start_entry(&manifest);
    if let Some(web) = &manifest.web {
        if web.port.is_some_and(|port| port < 1024)
            || ![&web.open_path, &web.health_path].into_iter().all(|path| {
                path.starts_with('/')
                    && !path.starts_with("//")
                    && !path.contains(['\\', '\r', '\n', '\0'])
            })
            || !start.is_some_and(|entry| {
                entry.execution != "terminal" && entry.args.iter().any(|arg| arg.contains("{port}"))
            })
        {
            return Err("WebUI 须使用本机路径，首选端口如有填写须至少为 1024，启动参数须包含 {port}".into());
        }
    }
    let (entry, directory, runtime) = if let Some(start) = start {
        config::resolve_entry(&path, start, false)?
    } else {
        (
            String::new(),
            path.to_string_lossy().into_owned(),
            String::new(),
        )
    };
    Ok(Plugin {
        manifest,
        location: path.to_string_lossy().into_owned(),
        entry,
        directory,
        runtime,
    })
}

fn resolve_entry_paths(
    path: &Path,
    command: &ManifestEntry,
    require_runtime: bool,
) -> Result<(String, String, String)> {
    let entry = contained(path, &command.path)?;
    let directory = contained(path, &command.working_directory)?;
    let extension = entry
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let kind_matches = match command.kind.as_str() {
        "exe" => extension == "exe",
        "batch" => matches!(extension.as_str(), "bat" | "cmd"),
        "powershell" => extension == "ps1",
        "python" | "node" | "dotnet" => true,
        _ => false,
    };
    if !entry.is_file() || !directory.is_dir() || !kind_matches {
        return Err("插件启动类型、入口或工作目录无效".into());
    }
    let runtime = if command.runtime.is_empty() {
        let exe = match command.kind.as_str() {
            "python" => "python.exe",
            "node" => "node.exe",
            "dotnet" => "dotnet.exe",
            _ => "",
        };
        if exe.is_empty() {
            String::new()
        } else {
            match crate::tts::find_in_path(exe) {
                Some(path) => path.to_string_lossy().into_owned(),
                None if require_runtime => {
                    return Err(format!("未找到 {exe}，请填写项目内的运行时"))
                }
                None => String::new(),
            }
        }
    } else {
        if require_runtime {
            contained(path, &command.runtime)?
                .to_string_lossy()
                .into_owned()
        } else {
            config::relative(&command.runtime)?;
            path.join(&command.runtime).to_string_lossy().into_owned()
        }
    };
    Ok((
        entry.to_string_lossy().into_owned(),
        directory.to_string_lossy().into_owned(),
        runtime,
    ))
}

pub fn find_plugin(db: &Connection, id: &str) -> Result<Plugin> {
    ensure_schema(db)?;
    let path: Option<String> = db
        .query_row("SELECT path FROM plugin_paths WHERE id = ?1", [id], |row| {
            row.get(0)
        })
        .optional()
        .map_err(error)?;
    let Some(path) = path.filter(|path| Path::new(path).is_dir()) else {
        return config::find_scanned(db, id);
    };
    let stored: Option<String> = db
        .query_row(
            "SELECT manifest FROM plugin_manifests WHERE id = ?1",
            [id],
            |row| row.get(0),
        )
        .optional()
        .map_err(error)?;
    let source = Path::new(&path).join("manifest.json");
    let configured =
        source.is_file() && read_json(&source).is_ok_and(|value| value["schemaVersion"] == 2);
    let plugin = if let Some(raw) = stored.filter(|_| !configured) {
        validate_plugin(
            local_path(&path)?,
            serde_json::from_str(&raw).map_err(error)?,
        )?
    } else {
        inspect_plugin(&path)?
    };
    if plugin.manifest.id != id {
        return Err("插件 ID 已变化，请重新登记".into());
    }
    Ok(plugin)
}

fn register(db: &Connection, plugin: &Plugin) -> Result<()> {
    if builtin_at(Path::new(&plugin.location))?.is_some() {
        return Err("该项目已有内置插件入口".into());
    }
    let existing: Option<String> = db
        .query_row(
            "SELECT path FROM plugin_paths WHERE id = ?1",
            [&plugin.manifest.id],
            |row| row.get(0),
        )
        .optional()
        .map_err(error)?;
    if existing
        .as_ref()
        .is_some_and(|path| path.to_lowercase() != plugin.location.to_lowercase())
    {
        return Err("此插件 ID 已用于其他目录".into());
    }
    if path_id(db, &plugin.location)?.is_some_and(|id| id != plugin.manifest.id) {
        return Err("该目录已用其他插件 ID 登记".into());
    }
    db.execute(
        "INSERT OR IGNORE INTO plugin_paths VALUES (?1, ?2)",
        params![plugin.manifest.id, plugin.location],
    )
    .map_err(error)?;
    Ok(())
}

fn reserved(id: &str) -> bool {
    id == BUILTIN_ID || crate::tts::by_id(id).is_some()
}

fn path_id(db: &Connection, path: &str) -> Result<Option<String>> {
    db.query_row(
        "SELECT id FROM plugin_paths WHERE path = ?1 COLLATE NOCASE",
        [path],
        |row| row.get(0),
    )
    .optional()
    .map_err(error)
}

fn save_project(db: &mut Connection, path: &str, manifest: Manifest) -> Result<String> {
    let plugin = validate_plugin(local_path(path)?, manifest)?;
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(error)?;
    if let Some(id) = path_id(&tx, &plugin.location)? {
        return Ok(id);
    }
    register(&tx, &plugin)?;
    tx.execute(
        "INSERT INTO plugin_manifests VALUES (?1, ?2)",
        params![
            plugin.manifest.id,
            serde_json::to_string(&plugin.manifest).map_err(error)?
        ],
    )
    .map_err(error)?;
    tx.commit().map_err(error)?;
    Ok(plugin.manifest.id)
}

fn inspect_project(db: &Connection, path: &str) -> Result<Value> {
    let path = local_path(path)?;
    if !path.is_dir() {
        return Err("项目目录不可访问".into());
    }
    if let Some(id) = path_id(db, &path.to_string_lossy())? {
        return Ok(json!({ "existing": id }));
    }
    if let Some(id) = builtin_at(&path)? {
        return Ok(json!({ "existing": id }));
    }
    if path.join("manifest.json").is_file() {
        return Ok(json!({ "plugin": inspect_plugin(&path.to_string_lossy())? }));
    }
    let mut entries = Vec::new();
    for entry in fs::read_dir(&path).map_err(error)?.flatten().take(500) {
        let file = entry.path();
        if !file.is_file() {
            continue;
        }
        let kind = match file
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase()
            .as_str()
        {
            "exe" => "exe",
            "bat" | "cmd" => "batch",
            "ps1" => "powershell",
            "py" => "python",
            "js" | "mjs" | "cjs" => "node",
            "dll" => "dotnet",
            _ => continue,
        };
        entries.push(json!({ "kind": kind, "path": entry.file_name().to_string_lossy() }));
    }
    entries.sort_by(|a, b| a["path"].as_str().cmp(&b["path"].as_str()));
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("新插件");
    let id: String = name
        .to_ascii_lowercase()
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '-' })
        .collect();
    let id = id.trim_matches('-');
    Ok(
        json!({ "path": path, "name": name, "id": if valid_key(id) { id } else { "local-plugin" }, "entries": entries }),
    )
}

fn builtin_at(path: &Path) -> Result<Option<&'static str>> {
    for builtin in &crate::tts::BUILTINS {
        if dunce::canonicalize(builtin.directory()?).is_ok_and(|directory| directory == path) {
            return Ok(Some(builtin.id));
        }
    }
    Ok(
        dunce::canonicalize(crate::tts::project_directory(crate::core::PLUGIN_DIRECTORY)?)
            .is_ok_and(|directory| directory == path)
            .then_some(BUILTIN_ID),
    )
}

fn layout_ids(db: &Connection) -> Result<Vec<String>> {
    let mut known = vec![BUILTIN_ID.to_string()];
    known.extend(crate::tts::BUILTINS.iter().map(|item| item.id.to_string()));
    let mut query = db
        .prepare("SELECT id FROM plugin_paths ORDER BY rowid")
        .map_err(error)?;
    let rows = query
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(error)?;
    known.extend(rows.collect::<rusqlite::Result<Vec<_>>>().map_err(error)?);
    if let Some(rows) = config::scan(db)?.as_array() {
        known.extend(rows.iter().filter_map(|row| {
            row["id"]
                .as_str()
                .or_else(|| row["path"].as_str())
                .map(str::to_owned)
        }));
    }
    let saved: Vec<String> = layout_value(db, "order")?
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    let mut order = Vec::new();
    for id in saved.into_iter().chain(known.iter().cloned()) {
        if known.contains(&id) && !order.contains(&id) {
            order.push(id);
        }
    }
    Ok(order)
}

fn layout_value(db: &Connection, key: &str) -> Result<Option<String>> {
    db.query_row(
        "SELECT value FROM plugin_layout WHERE key = ?1",
        [key],
        |row| row.get(0),
    )
    .optional()
    .map_err(error)
}

fn set_layout(db: &Connection, key: &str, value: &str) -> Result<()> {
    db.execute(
        "INSERT OR REPLACE INTO plugin_layout VALUES (?1, ?2)",
        params![key, value],
    )
    .map_err(error)?;
    Ok(())
}

fn layout(db: &Connection) -> Result<Value> {
    let mut query = db.prepare("SELECT key, value FROM plugin_layout WHERE key LIKE 'metadata:%'").map_err(error)?;
    let metadata = query.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))
        .map_err(error)?.collect::<rusqlite::Result<Vec<_>>>().map_err(error)?;
    let metadata: serde_json::Map<String, Value> = metadata.into_iter().filter_map(|(key, value)| {
        serde_json::from_str(&value).ok().map(|value| (key[9..].to_owned(), value))
    }).collect();
    Ok(
        json!({ "view": layout_value(db, "view")?.unwrap_or_else(|| "grid".into()), "order": layout_ids(db)?, "metadata": metadata }),
    )
}

fn plugins_registered(db: &Connection) -> Result<Vec<Value>> {
    let mut query = db
        .prepare("SELECT id, path FROM plugin_paths ORDER BY id")
        .map_err(error)?;
    let registered = query
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(error)?;
    let mut items = Vec::new();
    for (id, path) in &registered {
        let raw: Option<String> = db
            .query_row(
                "SELECT manifest FROM plugin_manifests WHERE id = ?1",
                [id],
                |row| row.get(0),
            )
            .optional()
            .map_err(error)?;
        let local_manifest = raw.and_then(|raw| serde_json::from_str::<Value>(&raw).ok());
        match find_plugin(db, id) {
            Ok(plugin) => {
                items.push(json!({ "id": id, "path": path, "registered": true, "plugin": plugin, "localManifest": local_manifest }))
            }
            Err(message) => {
                items.push(json!({ "id": id, "path": path, "registered": true, "error": message, "localManifest": local_manifest }))
            }
        }
    }
    Ok(items)
}

fn plugins(db: &Connection, data: &Path) -> Result<Value> {
    let mut items = plugins_registered(db)?;
    let registered: Vec<_> = items
        .iter()
        .filter_map(|row| {
            Some((
                row["id"].as_str()?.to_owned(),
                row["path"].as_str()?.to_owned(),
            ))
        })
        .collect();
    if let Some(root) = catalog::workspace(data)? {
        if let Ok(paths) = fs::read_dir(Path::new(&root).join("Plugins")) {
            for entry in paths.flatten().take(500) {
                let path = entry.path();
                if !path.join("manifest.json").is_file() {
                    continue;
                }
                let path = path.to_string_lossy();
                if registered
                    .iter()
                    .any(|item| item.1.eq_ignore_ascii_case(&path))
                {
                    continue;
                }
                match inspect_plugin(&path) {
                    Ok(plugin) => {
                        let clash = registered.iter().any(|item| item.0 == plugin.manifest.id);
                        items.push(json!({ "id": plugin.manifest.id, "path": path,
                            "plugin": plugin, "registered": false, "conflict": clash }));
                    }
                    Err(message) => {
                        items.push(json!({ "path": path, "registered": false, "error": message }))
                    }
                }
            }
        }
    }
    Ok(json!(items))
}

fn file_text(path: &Path) -> Result<String> {
    let meta = fs::symlink_metadata(path).map_err(error)?;
    if !meta.is_file() || meta.file_attributes() & 0x400 != 0 || meta.len() > 1024 * 1024 {
        return Err("SKILL.md 必须是 1 MiB 以内的普通文件".into());
    }
    fs::read_to_string(path).map_err(error)
}

fn copy_tree(source: &Path, target: &Path, bytes: &mut u64, depth: usize) -> Result<()> {
    if depth > 40 {
        return Err("文件夹层级过深".into());
    }
    fs::create_dir(target).map_err(error)?;
    for entry in fs::read_dir(source).map_err(error)? {
        let entry = entry.map_err(error)?;
        let meta = fs::symlink_metadata(entry.path()).map_err(error)?;
        if meta.file_attributes() & 0x400 != 0 {
            return Err("资料目录包含链接或目录联接".into());
        }
        let output = target.join(entry.file_name());
        if meta.is_dir() {
            copy_tree(&entry.path(), &output, bytes, depth + 1)?;
        } else if meta.is_file() {
            *bytes = bytes.checked_add(meta.len()).ok_or("资料过大")?;
            if *bytes > COPY_LIMIT {
                return Err("单次导入或备份超过 128 MiB".into());
            }
            fs::copy(entry.path(), output).map_err(error)?;
        }
    }
    Ok(())
}

fn fresh_copy(source: &Path, target: &Path) -> Result<()> {
    if target.exists() || target.starts_with(source) {
        return Err("请使用资料目录之外的全新路径".into());
    }
    let parent = target.parent().ok_or("缺少目标父目录")?;
    let stage = tempfile::tempdir_in(parent).map_err(error)?;
    let contents = stage.path().join("contents");
    copy_tree(source, &contents, &mut 0, 0)?;
    if target.exists() {
        return Err("目标目录已存在".into());
    }
    fs::rename(contents, target).map_err(error)
}

fn lookup_skill(db: &Connection, id: &str) -> Result<(String, String)> {
    db.query_row(
        "SELECT name, active FROM skills WHERE id = ?1",
        [id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )
    .optional()
    .map_err(error)?
    .ok_or_else(|| "技能记录不存在".into())
}

fn skill_rows(db: &Connection) -> Result<Vec<Value>> {
    let mut query = db
        .prepare("SELECT id, name, active, enabled FROM skills ORDER BY name")
        .map_err(error)?;
    let rows = query
        .query_map([], |row| {
            Ok(
                json!({ "id": row.get::<_, String>(0)?, "name": row.get::<_, String>(1)?,
            "active": row.get::<_, String>(2)?, "enabled": row.get::<_, bool>(3)? }),
            )
        })
        .map_err(error)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(error)
}

fn save_skill(
    db: &mut Connection,
    data: &Path,
    source: &Path,
    id: Option<String>,
) -> Result<Value> {
    let content = file_text(&source.join("SKILL.md"))?;
    let name = content
        .lines()
        .find_map(|line| line.strip_prefix("name:").map(str::trim))
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| {
            source
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("技能")
        });
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(error)?;
    if let Some(id) = &id {
        lookup_skill(&tx, id)?;
    }
    let id = id.unwrap_or_else(|| uuid::Uuid::new_v4().simple().to_string());
    let version = uuid::Uuid::new_v4().simple().to_string();
    let folder = data.join("skills").join(&id);
    fs::create_dir_all(&folder).map_err(error)?;
    fresh_copy(source, &folder.join(&version))?;
    tx.execute(
        "INSERT INTO skills (id, name, active) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET active = excluded.active",
        params![id, name, version],
    ).map_err(error)?;
    tx.execute(
        "INSERT INTO skill_versions (id, version) VALUES (?1, ?2)",
        params![id, version],
    )
    .map_err(error)?;
    tx.commit().map_err(error)?;
    Ok(json!({ "id": id, "version": version }))
}

fn credentials(db: &Connection) -> Result<Vec<String>> {
    let mut query = db
        .prepare("SELECT name FROM credential_refs ORDER BY name")
        .map_err(error)?;
    let rows = query.query_map([], |row| row.get(0)).map_err(error)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(error)
}

fn credential_target(name: &str) -> Result<Vec<u16>> {
    if !valid_key(name) {
        return Err("凭据名称使用字母、数字、点、下划线或连字符".into());
    }
    Ok(std::ffi::OsStr::new(&format!("ToolOrbit/{name}"))
        .encode_wide()
        .chain(Some(0))
        .collect())
}

fn save_credential(db: &Connection, name: &str, secret: String) -> Result<()> {
    if secret.is_empty() || secret.len() > 2560 {
        return Err("凭据需为 1 至 2560 字节".into());
    }
    let mut secret = secret.into_bytes();
    let mut target = credential_target(name)?;
    let mut credential: CREDENTIALW = unsafe { std::mem::zeroed() };
    credential.Type = CRED_TYPE_GENERIC;
    credential.TargetName = target.as_mut_ptr();
    credential.CredentialBlob = secret.as_mut_ptr();
    credential.CredentialBlobSize = secret.len() as u32;
    credential.Persist = CRED_PERSIST_LOCAL_MACHINE;
    let status = unsafe { CredWriteW(&credential, 0) };
    secret.fill(0);
    if status == 0 {
        return Err(error(std::io::Error::last_os_error()));
    }
    db.execute("INSERT OR IGNORE INTO credential_refs VALUES (?1)", [name])
        .map_err(error)?;
    Ok(())
}

fn backup(db: &Connection, data: &Path, path: &str) -> Result<Value> {
    let target = local_path(path)?;
    if target.exists() || target.starts_with(data) {
        return Err("备份目标须为应用数据之外的全新目录".into());
    }
    let parent = target.parent().ok_or("缺少备份父目录")?;
    let archive = tempfile::tempdir_in(parent).map_err(error)?;
    let stage = archive.path().join("backup");
    fs::create_dir(&stage).map_err(error)?;
    let catalog = catalog::dispatch(data, catalog::Action::Export)?;
    let bookmarks = crate::bookmarks::dispatch(data, crate::bookmarks::Action::List)?;
    let assets = stage.join("skills");
    fs::create_dir(&assets).map_err(error)?;
    let mut skills = skill_rows(db)?;
    skill_library::enrich_full_backup(db, &mut skills)?;
    let mut bytes = 0;
    for skill in &skills {
        let id = skill["id"].as_str().ok_or("技能记录缺少 ID")?;
        copy_tree(
            &data.join("skills").join(id),
            &assets.join(id),
            &mut bytes,
            0,
        )?;
    }
    let private = crate::privacy::private_ids(data)?;
    let mut plugin_layout = layout(db)?;
    if let Some(order) = plugin_layout["order"].as_array_mut() {
        order.retain(|id| id.as_str().is_none_or(|value| !private.iter().any(|item| item == value)));
    }
    if let Some(values) = plugin_layout["metadata"].as_object_mut() {
        for id in &private { values.remove(id); }
    }
    let mut plugin_rows = plugins(db, data)?;
    if let Some(rows) = plugin_rows.as_array_mut() {
        let mut protected_paths = Vec::new();
        for id in &private {
            if Path::new(id).is_absolute() { protected_paths.push(id.clone()); }
            if let Some(path) = db.query_row("SELECT path FROM plugin_paths WHERE id = ?1", [id], |row| row.get::<_, String>(0)).optional().map_err(error)? { protected_paths.push(path); }
            if let Ok((path, _)) = config::configured(db, id) { protected_paths.push(path.to_string_lossy().into_owned()); }
        }
        rows.retain(|row| {
            let private_id = row["id"].as_str().is_some_and(|id| private.iter().any(|value| value == id));
            let private_path = row["path"].as_str().is_some_and(|path| protected_paths.iter().any(|value| value.eq_ignore_ascii_case(path)));
            !private_id && !private_path
        });
    }
    let metadata = json!({ "schemaVersion": 1, "catalog": catalog, "skills": skills, "pluginLayout": plugin_layout,
        "profiles": runner::backup_profiles(data)?, "workspace": catalog::workspace(data)?,
        "plugins": plugin_rows, "credentialRefs": credentials(db)?, "bookmarks": bookmarks });
    let metadata = serde_json::to_vec(&metadata).map_err(error)?;
    if metadata.len() > catalog::IMPORT_LIMIT {
        return Err("备份索引超过 4 MiB，请缩小资料量后再试".into());
    }
    fs::write(stage.join("backup.json"), metadata).map_err(error)?;
    fs::rename(&stage, &target).map_err(error)?;
    Ok(json!({ "path": target }))
}

fn restore(db: &mut Connection, data: &Path, path: &str, commit: bool) -> Result<Value> {
    let source = local_path(path)?;
    let metadata = read_json(&contained(&source, "backup.json")?)?;
    if metadata["schemaVersion"].as_u64() != Some(1) {
        return Err("备份版本无效".into());
    }
    let catalog = catalog::dispatch(
        data,
        catalog::Action::Import {
            document: metadata["catalog"].clone(),
            commit: false,
        },
    )?;
    let skills = metadata["skills"].as_array().ok_or("备份缺少技能索引")?;
    let plugins = metadata["plugins"].as_array().ok_or("备份缺少插件索引")?;
    let references = metadata["credentialRefs"]
        .as_array()
        .ok_or("备份缺少凭据引用")?;
    let profiles: Vec<runner::SavedProfile> = if metadata["profiles"].is_null() {
        vec![]
    } else {
        serde_json::from_value(metadata["profiles"].clone()).map_err(error)?
    };
    let bookmarks = if metadata["bookmarks"].is_null() { Value::Null } else {
        crate::bookmarks::restore_if_empty(data, &metadata["bookmarks"], false)?
    };
    let workspace = metadata["workspace"]
        .as_str()
        .filter(|path| Path::new(path).is_dir());
    let mut valid_skills = Vec::new();
    for skill in skills {
        let id = skill["id"]
            .as_str()
            .filter(|value| uuid::Uuid::parse_str(value).is_ok())
            .ok_or("备份技能 ID 无效")?;
        let version = skill["active"]
            .as_str()
            .filter(|value| uuid::Uuid::parse_str(value).is_ok())
            .ok_or("备份技能版本无效")?;
        let name = skill["name"].as_str().ok_or("备份技能缺少名称")?;
        let folder = contained(&source, &format!("skills/{id}"))?;
        file_text(&contained(&folder, &format!("{version}/SKILL.md"))?)?;
        let exists = db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM skills WHERE id = ?1)",
                [id],
                |row| row.get::<_, bool>(0),
            )
            .map_err(error)?;
        if !exists {
            valid_skills.push((id, version, name, folder, skill));
        }
    }
    for reference in references {
        credential_target(reference.as_str().ok_or("备份凭据引用无效")?)?;
    }
    if !commit {
        return Ok(
            json!({ "catalog": catalog, "skills": valid_skills.iter().map(|item| item.2).collect::<Vec<_>>(),
            "plugins": plugins.iter().filter(|item| item["registered"] == true).map(|item| item["path"].clone()).collect::<Vec<_>>(),
            "credentialRefs": references, "profiles": profiles.len(), "workspace": workspace, "bookmarks": bookmarks }),
        );
    }
    catalog::dispatch(
        data,
        catalog::Action::Import {
            document: metadata["catalog"].clone(),
            commit: true,
        },
    )?;
    runner::restore_profiles(data, profiles)?;
    if !metadata["bookmarks"].is_null() {
        crate::bookmarks::restore_if_empty(data, &metadata["bookmarks"], true)?;
    }
    if let Some(path) = workspace {
        if catalog::workspace(data)?.is_none() {
            catalog::dispatch(data, catalog::Action::SetRoot { path: path.into() })?;
        }
    }
    skill_library::schema(db)?;
    for (id, version, name, folder, entry) in &valid_skills {
        let tx = db
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(error)?;
        let target = data.join("skills").join(id);
        fs::create_dir_all(target.parent().ok_or("技能目录无效")?).map_err(error)?;
        fresh_copy(folder, &target)?;
        tx.execute(
            "INSERT INTO skills (id, name, active, enabled) VALUES (?1, ?2, ?3, ?4)",
            params![id, name, version, entry["enabled"].as_bool().unwrap_or(true)],
        )
        .map_err(error)?;
        skill_library::restore_full_metadata(&tx, id, entry)?;
        for item in fs::read_dir(&target).map_err(error)? {
            let file = item.map_err(error)?;
            let snapshot = file.file_name().to_string_lossy().into_owned();
            if uuid::Uuid::parse_str(&snapshot).is_ok() && file.path().join("SKILL.md").is_file() {
                tx.execute(
                    "INSERT INTO skill_versions (id, version) VALUES (?1, ?2)",
                    params![id, snapshot],
                )
                .map_err(error)?;
            }
        }
        tx.commit().map_err(error)?;
    }
    let mut skipped_plugins = Vec::new();
    for item in plugins.iter().filter(|item| item["registered"] == true) {
        if let Some(path) = item["path"].as_str() {
            let saved = if !item["localManifest"].is_null() {
                serde_json::from_value::<Manifest>(item["localManifest"].clone())
                    .map_err(error)
                    .and_then(|manifest| save_project(db, path, manifest).map(|_| ()))
            } else {
                inspect_plugin(path).and_then(|plugin| {
                    if item["id"].as_str() != Some(&plugin.manifest.id) {
                        return Err("插件 ID 已变化".into());
                    }
                    register(db, &plugin)
                })
            };
            if saved.is_err() {
                skipped_plugins.push(path);
            }
        }
    }
    if let Some(view @ ("grid" | "cards" | "list")) = metadata["pluginLayout"]["view"].as_str() {
        set_layout(db, "view", view)?;
    }
    if let Ok(order) =
        serde_json::from_value::<Vec<String>>(metadata["pluginLayout"]["order"].clone())
    {
        set_layout(db, "order", &serde_json::to_string(&order).map_err(error)?)?;
    }
    if let Some(entries) = metadata["pluginLayout"]["metadata"].as_object() {
        let known = layout_ids(db)?;
        for (id, value) in entries {
            let category = value["category"].as_str();
            let tags = value["tags"].as_array();
            let favorite = value["favorite"].as_bool();
            let valid = category.is_some_and(|value| value.len() <= 200)
                && tags.is_some_and(|values| values.len() <= 50 && values.iter().all(|value| value.as_str().is_some_and(|tag| tag.len() <= 200)))
                && favorite.is_some();
            let key = format!("metadata:{id}");
            if known.contains(id) && valid && layout_value(db, &key)?.is_none() {
                set_layout(db, &key, &value.to_string())?;
            }
        }
    }
    for reference in references {
        db.execute(
            "INSERT OR IGNORE INTO credential_refs VALUES (?1)",
            [reference.as_str()],
        )
        .map_err(error)?;
    }
    Ok(json!({ "skills": valid_skills.len(), "skippedPlugins": skipped_plugins }))
}

pub fn dispatch(data: &Path, action: Action) -> Result<Value> {
    let mut db = db(data)?;
    match action {
        Action::PrepareBaidu { .. } => Err("准备操作需要本机核心".into()),
        Action::SkillLibrary { request } => skill_library::dispatch(&mut db, data, request),
        Action::ScanPlugins => config::scan(&db),
        Action::ReadPluginConfig { path } => config::read(&db, &path),
        Action::SavePluginConfig {
            path,
            manifest,
            expected,
        } => config::save(&mut db, &path, manifest, expected),
        Action::PluginRequirements { id } => config::requirements(&db, &id),
        Action::Terminal { request } => crate::terminal::dispatch(data, request),
        Action::Skills => Ok(json!(skill_rows(&db)?)),
        Action::ImportSkill { path, id } => save_skill(&mut db, data, &local_path(&path)?, id),
        Action::ReadSkill { id } => {
            let (_, active) = lookup_skill(&db, &id)?;
            let mut query = db
                .prepare(
                    "SELECT version, date FROM skill_versions WHERE id = ?1 ORDER BY rowid DESC",
                )
                .map_err(error)?;
            let versions = query.query_map([&id], |row| Ok(json!({ "version": row.get::<_, String>(0)?, "date": row.get::<_, i64>(1)? })))
                .map_err(error)?.collect::<rusqlite::Result<Vec<_>>>().map_err(error)?;
            Ok(
                json!({ "content": file_text(&data.join("skills").join(&id).join(&active).join("SKILL.md"))?, "versions": versions }),
            )
        }
        Action::RestoreSkill { id, version } => {
            let changed = db
                .execute(
                    "UPDATE skills SET active = ?2 WHERE id = ?1 AND EXISTS
                (SELECT 1 FROM skill_versions WHERE id = ?1 AND version = ?2)",
                    params![id, version],
                )
                .map_err(error)?;
            if changed == 0 {
                return Err("技能版本不存在".into());
            }
            Ok(Value::Null)
        }
        Action::ExportSkill { id, path } => {
            let (_, active) = lookup_skill(&db, &id)?;
            fresh_copy(
                &data.join("skills").join(id).join(active),
                &local_path(&path)?,
            )?;
            Ok(Value::Null)
        }
        Action::SetSkill { id, enabled } => {
            db.execute(
                "UPDATE skills SET enabled = ?2 WHERE id = ?1",
                params![id, enabled],
            )
            .map_err(error)?;
            Ok(Value::Null)
        }
        Action::Plugins => plugins(&db, data),
        Action::InspectProject { path } => inspect_project(&db, &path),
        Action::SaveProject { path, manifest } => {
            Ok(json!({ "id": save_project(&mut db, &path, manifest)? }))
        }
        Action::ExportManifest { id } => {
            let saved: Option<String> = db
                .query_row(
                    "SELECT manifest FROM plugin_manifests WHERE id = ?1",
                    [&id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(error)?;
            match saved {
                Some(raw) => serde_json::from_str(&raw).map_err(error),
                None => Ok(json!(find_plugin(&db, &id)?.manifest)),
            }
        }
        Action::PrepareBuiltin { id } => {
            crate::tts::by_id(&id)
                .ok_or("无法识别安装入口")?
                .prepare()?;
            Ok(Value::Null)
        }
        Action::OpenPluginFolder { id } => {
            let (path, _) = config::configured(&db, &id)?;
            if !path.is_dir() {
                return Err("源码目录不可访问".into());
            }
            std::process::Command::new("explorer.exe")
                .arg(path)
                .spawn()
                .map_err(error)?;
            Ok(Value::Null)
        }
        Action::PluginLayout => {
            let mut value = layout(&db)?;
            let mut builtins = Vec::new();
            for item in crate::tts::BUILTINS {
                let path = item.directory()?;
                let installer = item.can_prepare(&path);
                builtins.push(json!({ "id": item.id, "name": item.name, "description": item.description,
                    "path": path, "missing": item.missing(&path), "canPrepare": installer,
                    "needsAux": item.id == "index-tts" && !crate::tts::index_aux_ready(&path) }));
            }
            value["builtins"] = json!(builtins);
            Ok(value)
        }
        Action::SetPluginMetadata { id, category, tags, favorite } => {
            if !layout_ids(&db)?.contains(&id) { return Err("插件已变化，请刷新列表".into()); }
            let category = category.trim();
            let mut unique = Vec::new();
            for tag in tags {
                let tag = tag.trim();
                if !tag.is_empty() && !unique.iter().any(|value: &String| value == tag) { unique.push(tag.to_owned()); }
            }
            if category.len() > 200 || unique.len() > 50 || unique.iter().any(|tag| tag.len() > 200) { return Err("分类或标签过长".into()); }
            set_layout(&db, &format!("metadata:{id}"), &json!({"category": category, "tags": unique, "favorite": favorite}).to_string())?;
            layout(&db)
        }
        Action::SetPluginView { view } => {
            if !matches!(view.as_str(), "grid" | "cards" | "list") {
                return Err("无效视图".into());
            }
            set_layout(&db, "view", &view)?;
            Ok(layout(&db)?)
        }
        Action::MovePlugin { id, before } => {
            let tx = db
                .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                .map_err(error)?;
            let mut order = layout_ids(&tx)?;
            if !order.contains(&id) || before.as_ref().is_some_and(|other| !order.contains(other)) {
                return Err("插件已变化，请刷新列表".into());
            }
            if before.as_ref() != Some(&id) {
                order.retain(|item| item != &id);
                let position = before
                    .as_ref()
                    .and_then(|target| order.iter().position(|id| id == target))
                    .unwrap_or(order.len());
                order.insert(position, id);
                set_layout(&tx, "order", &serde_json::to_string(&order).map_err(error)?)?;
            }
            tx.commit().map_err(error)?;
            layout(&db)
        }
        Action::InspectPlugin { path } => Ok(json!(inspect_plugin(&path)?)),
        Action::RegisterPlugin { path, confirmed } => {
            let plugin = inspect_plugin(&path)?;
            if plugin.manifest != confirmed {
                return Err("插件声明已变化，请重新确认".into());
            }
            let tx = db
                .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                .map_err(error)?;
            let id = if let Some(id) = path_id(&tx, &plugin.location)? {
                id
            } else {
                register(&tx, &plugin)?;
                plugin.manifest.id
            };
            tx.commit().map_err(error)?;
            Ok(json!({ "id": id }))
        }
        Action::RemovePlugin { id } => {
            db.execute("DELETE FROM plugin_paths WHERE id = ?1", [&id])
                .map_err(error)?;
            Ok(Value::Null)
        }
        Action::Credentials => Ok(json!(credentials(&db)?)),
        Action::SaveCredential { name, secret } => {
            save_credential(&db, &name, secret)?;
            Ok(Value::Null)
        }
        Action::RemoveCredential { name } => {
            let target = credential_target(&name)?;
            // 旧数据中的引用仍可能对应升级前存入 Windows 的凭据。
            let previous_target: Vec<u16> = format!("Baigong/{name}")
                .encode_utf16()
                .chain(Some(0))
                .collect();
            for key in [&target, &previous_target] {
                if unsafe { CredDeleteW(key.as_ptr(), CRED_TYPE_GENERIC, 0) } == 0 {
                    let failure = std::io::Error::last_os_error();
                    if failure.raw_os_error() != Some(1168) {
                        return Err(error(failure));
                    }
                }
            }
            db.execute("DELETE FROM credential_refs WHERE name = ?1", [&name])
                .map_err(error)?;
            Ok(Value::Null)
        }
        Action::Backup { path } => backup(&db, data, &path),
        Action::Restore { path, commit } => restore(&mut db, data, &path, commit),
    }
}

pub fn run(core: &crate::core::Core, action: Action) -> Result<Value> {
    if let Action::PrepareBaidu { project } = action {
        core.prepare(&project)?;
        Ok(Value::Null)
    } else {
        dispatch(core.data_path(), action)
    }
}

pub fn run_guarded(core: &crate::core::Core, action: Action, token: Option<&str>) -> Result<Value> {
    let data = core.data_path();
    if let Action::Terminal { request } = action {
        return crate::terminal::dispatch_guarded(data, request, token);
    }
    let authorized = token.is_some_and(|value| crate::privacy::authorized(data, value));
    let mut private_paths = Vec::new();
    if !authorized {
        let db = db(data)?;
        for id in crate::privacy::private_ids(data)? {
            if Path::new(&id).is_absolute() { private_paths.push(id.clone()); }
            if let Some(path) = db.query_row("SELECT path FROM plugin_paths WHERE id = ?1", [&id], |row| row.get::<_, String>(0)).optional().map_err(error)? {
                private_paths.push(path);
            }
            if let Some(builtin) = crate::tts::by_id(&id) { private_paths.push(builtin.directory()?.to_string_lossy().into_owned()); }
            if id == BUILTIN_ID { private_paths.push(crate::tts::project_directory(crate::core::PLUGIN_DIRECTORY)?.to_string_lossy().into_owned()); }
            if let Ok((path, _)) = config::configured(&db, &id) { private_paths.push(path.to_string_lossy().into_owned()); }
        }
    }
    let path_is_private = |path: &str| {
        let requested = dunce::canonicalize(path).unwrap_or_else(|_| PathBuf::from(path));
        private_paths.iter().any(|value| {
            let protected = dunce::canonicalize(value).unwrap_or_else(|_| PathBuf::from(value));
            requested == protected || requested.starts_with(&protected)
        })
    };
    let path = match &action {
        Action::ReadPluginConfig { path } | Action::SavePluginConfig { path, .. }
        | Action::InspectPlugin { path } | Action::InspectProject { path }
        | Action::SaveProject { path, .. } | Action::RegisterPlugin { path, .. } => Some(path.as_str()),
        _ => None,
    };
    if path.is_some_and(path_is_private) { return Err("隐私空间已锁定，请重新解锁".into()); }
    let scan_icons = matches!(&action, Action::ScanPlugins);
    let filter_rows = scan_icons || matches!(&action, Action::Plugins);
    let filter_layout = matches!(&action, Action::PluginLayout | Action::SetPluginView { .. } | Action::MovePlugin { .. } | Action::SetPluginMetadata { .. });
    let id = match &action {
        Action::PluginRequirements { id } | Action::SetPluginMetadata { id, .. }
        | Action::MovePlugin { id, .. } | Action::PrepareBuiltin { id }
        | Action::RemovePlugin { id } | Action::ExportManifest { id }
        | Action::OpenPluginFolder { id } => Some(id.as_str()),
        Action::PrepareBaidu { .. } => Some(BUILTIN_ID),
        _ => None,
    };
    if let Some(id) = id { crate::privacy::require_access(data, token, id)?; }
    let mut result = run(core, action)?;
    if let Some(rows) = result.as_array_mut().filter(|_| filter_rows) {
        let mut visible = Vec::new();
        for mut row in rows.drain(..) {
            if row.get("path").and_then(Value::as_str).is_some_and(path_is_private) { continue; }
            if let Some(id) = row.get("id").and_then(Value::as_str) {
                if crate::privacy::is_private(data, id)? && !token.is_some_and(|value| crate::privacy::authorized(data, value)) { continue; }
            }
            if scan_icons { attach_plugin_icon(&mut row); }
            visible.push(row);
        }
        *rows = visible;
    }
    if let Some(layout) = result.as_object_mut().filter(|_| filter_layout) {
        let mut private = Vec::new();
        if let Some(order) = layout.get_mut("order").and_then(Value::as_array_mut) {
            let mut visible = Vec::new();
            for id in order.drain(..) {
                if let Some(key) = id.as_str() {
                    if crate::privacy::is_private(data, key)? && !token.is_some_and(|value| crate::privacy::authorized(data, value)) { private.push(key.to_owned()); continue; }
                }
                visible.push(id);
            }
            *order = visible;
        }
        if let Some(entries) = layout.get_mut("metadata").and_then(Value::as_object_mut) { for id in &private { entries.remove(id); } }
        if let Some(entries) = layout.get_mut("builtins").and_then(Value::as_array_mut) {
            entries.retain(|item| item["id"].as_str().is_none_or(|id| !private.iter().any(|key| key == id)));
            for item in entries { attach_plugin_icon(item); }
            if !private.iter().any(|id| id == BUILTIN_ID) {
                let path = crate::tts::project_directory(crate::core::PLUGIN_DIRECTORY)?;
                if let Some(icon) = plugin_icon(&path) {
                    layout.insert("baiduIconData".into(), json!(icon));
                }
            }
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_omits_private_plugin_metadata() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("data");
        let connection = db(&data).unwrap();
        connection.execute_batch("CREATE TABLE private_plugins (id TEXT PRIMARY KEY); INSERT INTO private_plugins VALUES ('baidu-pan-transfers');").unwrap();
        set_layout(&connection, "metadata:baidu-pan-transfers", &json!({"category":"私有分类","tags":["私有标签"],"favorite":true}).to_string()).unwrap();
        let target = root.path().join("backup");
        backup(&connection, &data, target.to_str().unwrap()).unwrap();
        let result: Value = serde_json::from_slice(&fs::read(target.join("backup.json")).unwrap()).unwrap();
        assert!(result["pluginLayout"]["metadata"]["baidu-pan-transfers"].is_null());
        assert!(!result["pluginLayout"]["order"].as_array().unwrap().iter().any(|id| id == "baidu-pan-transfers"));
    }

    #[test]
    fn quick_add_exposes_a_text_filename_and_keeps_the_source_directory_untouched() {
        let local = tempfile::tempdir().unwrap();
        let project = local.path().join("示例项目");
        fs::create_dir(&project).unwrap();
        fs::write(project.join("应用.exe"), []).unwrap();
        let data = local.path().join("data");
        let mut connection = db(&data).unwrap();
        let path = project.to_string_lossy();
        let inspected = inspect_project(&connection, &path).unwrap();
        assert_eq!(inspected["entries"][0]["path"], "应用.exe");
        let manifest = serde_json::from_value(json!({
            "schemaVersion": 1, "id": "valid-example", "name": "示例", "version": "1",
            "entry": { "kind": "exe", "path": "应用.exe" }
        }))
        .unwrap();
        assert_eq!(
            save_project(&mut connection, &path, manifest).unwrap(),
            "valid-example"
        );
        assert!(!project.join("manifest.json").exists());
        assert_eq!(
            inspect_project(&connection, &path).unwrap()["existing"],
            "valid-example"
        );
    }
}
