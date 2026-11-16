use super::*;

pub fn start_entry(manifest: &Manifest) -> Option<&ManifestEntry> {
    manifest
        .actions
        .get("start")
        .or_else(|| (!manifest.entry.empty()).then_some(&manifest.entry))
}

pub fn is_terminal(entry: &ManifestEntry) -> bool {
    entry.execution == "terminal"
}

pub fn relative(value: &str) -> Result<()> {
    if value.contains([':', '\0'])
        || Path::new(value)
            .components()
            .any(|part| !matches!(part, Component::Normal(_) | Component::CurDir))
    {
        return Err("请使用项目内相对路径".into());
    }
    Ok(())
}

pub fn resolve_entry(
    path: &Path,
    entry: &ManifestEntry,
    runtime: bool,
) -> Result<(String, String, String)> {
    if entry.path.is_empty() {
        return Err("请选择操作脚本".into());
    }
    relative(&entry.path)?;
    relative(&entry.working_directory)?;
    relative(&entry.runtime)?;
    resolve_entry_paths(path, entry, runtime)
}

pub fn validate_actions(path: &Path, manifest: &Manifest) -> Result<()> {
    if manifest.schema_version == 1 && !manifest.entry.empty() {
        return Ok(());
    }
    if manifest.schema_version == 1 || (!reserved(&manifest.id) && manifest.actions.is_empty()) {
        return Err("请至少配置一个插件操作".into());
    }
    if manifest.id == BUILTIN_ID
        && (manifest.actions.contains_key("start") || manifest.web.is_some())
    {
        return Err("百度网盘的启动与停止由内置服务适配器管理".into());
    }
    for (role, action) in &manifest.actions {
        if !matches!(role.as_str(), "start" | "prepare" | "check" | "menu")
            || !matches!(action.execution.as_str(), "" | "managed" | "terminal")
            || (role == "menu" && action.execution != "terminal")
            || (role == "check" && action.execution == "terminal")
            || action.args.len() > 64
            || action
                .args
                .iter()
                .any(|arg| arg.contains('\0') || arg.len() > 4096)
        {
            return Err("操作用途、参数或运行方式无效".into());
        }
        resolve_entry(path, action, false)?;
    }
    for path in &manifest.requirements {
        if path.is_empty() {
            return Err("环境要求路径不能为空".into());
        }
        relative(path)?;
    }
    Ok(())
}

fn directories(db: &Connection) -> Result<Vec<PathBuf>> {
    let mut roots = vec![crate::tts::plugins_dir()?];
    let workspace: Option<String> = db
        .query_row(
            "SELECT value FROM catalog_settings WHERE key = 'root'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(error)?;
    if let Some(workspace) = workspace {
        roots.push(PathBuf::from(workspace).join("Plugins"));
    }
    let mut directories = std::collections::BTreeSet::new();
    for root in roots {
        let Ok(entries) = fs::read_dir(root) else {
            continue;
        };
        for entry in entries.flatten().take(500) {
            if !entry.file_type().is_ok_and(|kind| kind.is_dir())
                || entry.file_name().to_string_lossy().starts_with('.')
            {
                continue;
            }
            if fs::symlink_metadata(entry.path())
                .is_ok_and(|metadata| metadata.file_attributes() & 0x400 != 0)
            {
                continue;
            }
            if let Ok(path) = dunce::canonicalize(entry.path()) {
                directories.insert(path);
            }
        }
    }
    Ok(directories.into_iter().collect())
}

fn scanned_plugins(db: &Connection) -> Result<Vec<(PathBuf, Result<Plugin>)>> {
    Ok(directories(db)?
        .into_iter()
        .filter_map(|path| {
            if builtin_at(&path).ok().flatten().is_some() {
                return None;
            }
            let plugin = if path.join("manifest.json").is_file() {
                inspect_plugin(&path.to_string_lossy())
            } else {
                match standard_manifest(&path) {
                    Ok(Some(manifest)) => validate_plugin(path.clone(), manifest),
                    Ok(None) => return None,
                    Err(failure) => Err(failure),
                }
            };
            Some((path, plugin))
        })
        .collect())
}

pub fn find_scanned(db: &Connection, id: &str) -> Result<Plugin> {
    let mut matching = scanned_plugins(db)?
        .into_iter()
        .filter_map(|(_, plugin)| plugin.ok())
        .filter(|plugin| plugin.manifest.id == id);
    let plugin = matching.next().ok_or("未找到已配置插件")?;
    if matching.next().is_some() {
        return Err("扫描目录中存在相同插件 ID".into());
    }
    Ok(plugin)
}

pub fn scan(db: &Connection) -> Result<Value> {
    let mut rows = Vec::new();
    let mut counts = std::collections::HashMap::<String, usize>::new();
    let entries = scanned_plugins(db)?;
    for (_, plugin) in &entries {
        if let Ok(plugin) = plugin {
            *counts.entry(plugin.manifest.id.clone()).or_default() += 1;
        }
    }
    let discovered = entries
        .iter()
        .map(|(path, _)| path.clone())
        .collect::<std::collections::HashSet<_>>();
    for (path, result) in entries {
        let path = path.to_string_lossy();
        if path_id(db, &path)?.is_some() {
            continue;
        }
        match result {
            Ok(plugin) => {
                let id = &plugin.manifest.id;
                let duplicate = counts[id] > 1 || db.query_row(
                    "SELECT EXISTS(SELECT 1 FROM plugin_paths WHERE id = ?1)", [id], |row| row.get::<_, bool>(0)
                ).map_err(error)?;
                if duplicate {
                    rows.push(json!({ "path": path, "name": plugin.manifest.name, "error": "插件 ID 重复", "registered": false }));
                } else {
                    let missing = missing(Path::new(path.as_ref()), &plugin.manifest);
                    rows.push(json!({ "id": id, "path": path, "registered": true, "plugin": plugin, "missing": missing }));
                }
            }
            Err(message) => rows.push(json!({ "path": path, "name": Path::new(path.as_ref()).file_name().and_then(|s| s.to_str()), "error": message, "registered": false })),
        }
    }
    for path in directories(db)? {
        if discovered.contains(&path)
            || builtin_at(&path)?.is_some()
            || path_id(db, &path.to_string_lossy())?.is_some()
        {
            continue;
        }
        rows.push(json!({ "path": path, "name": path.file_name().and_then(|s| s.to_str()), "registered": false }));
    }
    let mut registered = plugins_registered(db)?;
    registered.extend(rows);
    Ok(json!(registered))
}

fn known_path(db: &Connection, path: &str) -> Result<PathBuf> {
    let path = local_path(path)?;
    if builtin_at(&path)?.is_some()
        || path_id(db, &path.to_string_lossy())?.is_some()
        || directories(db)?.contains(&path)
    {
        return Ok(path);
    }
    Err("请选择扫描列表中的插件目录".into())
}

fn current_source(path: &Path) -> Result<Option<String>> {
    let file = path.join("manifest.json");
    match fs::symlink_metadata(&file) {
        Ok(meta)
            if meta.len() <= 128 * 1024
                && meta.is_file()
                && meta.file_attributes() & 0x400 == 0 =>
        {
            fs::read_to_string(file).map(Some).map_err(error)
        }
        Ok(_) => Err("Manifest 须为 128 KiB 以内的普通文件".into()),
        Err(failure) if failure.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(failure) => Err(error(failure)),
    }
}

fn standard_manifest(path: &Path) -> Result<Option<Manifest>> {
    let mut starts = Vec::new();
    for operations in ["script", ""] {
        let directory = path.join(operations);
        if operations == "script" && !directory.is_dir() {
            continue;
        }
        for file in fs::read_dir(directory).map_err(error)?.flatten() {
            let name = file.file_name().to_string_lossy().into_owned();
            for suffix in ["_启动.bat", "_启动WebUI.bat"] {
                if let Some(prefix) = name.strip_suffix(suffix) {
                    starts.push((prefix.to_owned(), suffix == "_启动WebUI.bat", operations));
                }
            }
        }
    }
    if starts.is_empty() {
        return Ok(None);
    }
    if starts.len() != 1 {
        return Err("存在多个标准启动入口".into());
    }
    let (prefix, web, operations) = &starts[0];
    if !valid_key(prefix) || *prefix != prefix.to_ascii_lowercase() {
        return Err("标准脚本前缀须为稳定的小写英文标识".into());
    }
    let mut manifest = suggested(path, None)?;
    manifest.id.clone_from(prefix);
    for (role, suffix) in [
        ("start", if *web { "启动WebUI" } else { "启动" }),
        ("check", "环境检查"),
        ("prepare", "环境安装"),
        ("menu", "综合"),
    ] {
        let base = format!("{prefix}_{suffix}");
        let folder = if role == "menu" { "" } else { *operations };
        let base = if folder.is_empty() {
            base
        } else {
            format!("{folder}/{base}")
        };
        let bat = format!("{base}.bat");
        let companion = if role == "menu" && path.join(format!("script/{base}.ps1")).is_file() {
            format!("script/{base}.ps1")
        } else {
            format!("{base}.ps1")
        };
        if !path.join(&bat).is_file() || !path.join(companion).is_file() {
            return Err(format!("标准脚本缺少 {base} 的 BAT 或 PS1 文件"));
        }
        manifest.actions.insert(
            role.into(),
            ManifestEntry {
                kind: "batch".into(),
                path: bat,
                working_directory: ".".into(),
                args: if role == "start" && *web {
                    ["-HostAddress", "{host}", "-Port", "{port}"]
                        .map(str::to_owned)
                        .to_vec()
                } else {
                    vec![]
                },
                execution: if role == "menu" {
                    "terminal"
                } else {
                    "managed"
                }
                .into(),
                ..Default::default()
            },
        );
    }
    Ok(Some(manifest))
}

fn suggested(path: &Path, builtin: Option<&str>) -> Result<Manifest> {
    let name = path
        .file_name()
        .and_then(|part| part.to_str())
        .unwrap_or("插件");
    let title = match builtin {
        Some(BUILTIN_ID) => crate::core::PLUGIN_DIRECTORY,
        Some(id) => crate::tts::by_id(id).map_or(name, |item| item.name),
        None => name,
    };
    let key = name
        .to_ascii_lowercase()
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '-' })
        .collect::<String>();
    let key = key.trim_matches('-');
    let mut manifest: Manifest = serde_json::from_value(json!({
        "schemaVersion": 2, "id": builtin.unwrap_or(if valid_key(key) { key } else { "local-plugin" }),
        "name": title, "version": "1.0.0", "icon": if builtin == Some(BUILTIN_ID) { "drive" } else if builtin.is_some() { "audio" } else { "app" }
    })).map_err(error)?;
    let defaults: &[(&str, &str, &str, &[&str], &str)] = match builtin {
        Some(BUILTIN_ID) => &[(
            "menu",
            "powershell",
            "script/menu.ps1",
            &[],
            "terminal",
        )],
        Some("gpt-sovits") => &[
            (
                "prepare",
                "powershell",
                "script/install-env.ps1",
                &[],
                "managed",
            ),
            (
                "check",
                "powershell",
                "script/check-env.ps1",
                &[],
                "managed",
            ),
            (
                "menu",
                "powershell",
                "script/menu.ps1",
                &[],
                "terminal",
            ),
        ],
        Some("index-tts") => &[
            (
                "prepare",
                "powershell",
                "script/install-env.ps1",
                &[],
                "managed",
            ),
            (
                "check",
                "powershell",
                "script/check-env.ps1",
                &[],
                "managed",
            ),
            (
                "menu",
                "powershell",
                "script/menu.ps1",
                &[],
                "terminal",
            ),
        ],
        Some("qwen3-tts") => &[
            (
                "prepare",
                "powershell",
                "script/install-env.ps1",
                &[],
                "managed",
            ),
            (
                "check",
                "powershell",
                "script/check-env.ps1",
                &[],
                "managed",
            ),
            (
                "menu",
                "powershell",
                "script/menu.ps1",
                &[],
                "terminal",
            ),
        ],
        _ => &[],
    };
    for (role, kind, file, args, execution) in defaults {
        if path.join(file).is_file() {
            manifest.actions.insert(
                (*role).into(),
                ManifestEntry {
                    kind: (*kind).into(),
                    path: (*file).into(),
                    working_directory: ".".into(),
                    runtime: String::new(),
                    args: args.iter().map(|arg| (*arg).into()).collect(),
                    execution: (*execution).into(),
                },
            );
        }
    }
    Ok(manifest)
}

pub fn configured(db: &Connection, id: &str) -> Result<(PathBuf, Manifest)> {
    let builtin_path = if id == BUILTIN_ID {
        Some(crate::tts::plugins_dir()?.join(crate::core::PLUGIN_DIRECTORY))
    } else {
        crate::tts::by_id(id)
            .map(|item| item.directory())
            .transpose()?
    };
    if let Some(path) = builtin_path {
        let path = local_path(&path.to_string_lossy())?;
        let manifest = if let Some(raw) = current_source(&path)? {
            let manifest: Manifest = serde_json::from_str(&raw).map_err(error)?;
            if manifest.id != id {
                return Err("内置插件的 ID 已变化".into());
            }
            validate_plugin(path.clone(), manifest)?.manifest
        } else {
            suggested(&path, Some(id))?
        };
        return Ok((path, manifest));
    }
    let plugin = find_plugin(db, id)?;
    Ok((PathBuf::from(plugin.location), plugin.manifest))
}

pub fn read(db: &Connection, path: &str) -> Result<Value> {
    let path = known_path(db, path)?;
    let source = current_source(&path)?;
    let existing = path_id(db, &path.to_string_lossy())?;
    let builtin = builtin_at(&path)?;
    let mut manifest = if let Some(source) = &source {
        serde_json::from_str(source).map_err(error)?
    } else if let Some(id) = existing {
        find_plugin(db, &id)?.manifest
    } else {
        match builtin {
            Some(id) => suggested(&path, Some(id))?,
            None => standard_manifest(&path)
                .ok()
                .flatten()
                .unwrap_or(suggested(&path, None)?),
        }
    };
    if let Some(start) = start_entry(&manifest).cloned() {
        manifest.actions.entry("start".into()).or_insert(start);
    }
    manifest.entry = ManifestEntry::default();
    manifest.schema_version = 2;
    let mut entries = Vec::new();
    for dir in ["", "script", "scripts", "bin", "launcher"] {
        let directory = path.join(dir);
        if directory != path
            && dunce::canonicalize(&directory).is_ok_and(|value| !value.starts_with(&path))
        {
            continue;
        }
        let Ok(files) = fs::read_dir(directory) else {
            continue;
        };
        for file in files.flatten().take(200) {
            if !file.file_type().is_ok_and(|ty| ty.is_file()) {
                continue;
            }
            let file = file.path();
            let kind = match file
                .extension()
                .and_then(|s| s.to_str())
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
            entries.push(json!({ "kind": kind, "path": file.strip_prefix(&path).map_err(error)?.to_string_lossy() }));
        }
    }
    entries.sort_by(|a, b| a["path"].as_str().cmp(&b["path"].as_str()));
    Ok(
        json!({ "path": path, "manifest": manifest, "source": source, "entries": entries, "fixedId": builtin.is_some() || source.is_some() || path_id(db, &path.to_string_lossy())?.is_some(), "builtinStart": builtin == Some(BUILTIN_ID) }),
    )
}

fn atomic(path: &Path, name: &str, content: &[u8]) -> Result<()> {
    use std::io::Write;
    let mut staged = tempfile::NamedTempFile::new_in(path).map_err(error)?;
    staged.write_all(content).map_err(error)?;
    staged.as_file().sync_all().map_err(error)?;
    staged.persist(path.join(name)).map_err(error)?;
    Ok(())
}

pub fn save(
    db: &mut Connection,
    path: &str,
    manifest: Manifest,
    expected: Option<String>,
) -> Result<Value> {
    let path = known_path(db, path)?;
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(error)?;
    let id = &manifest.id;
    if manifest.schema_version != 2 || !manifest.entry.empty() {
        return Err("请保存新版操作配置".into());
    }
    validate_plugin(path.clone(), manifest.clone())?;
    let old = current_source(&path)?;
    if old != expected {
        return Err("Manifest 已在外部修改，请重新加载配置".into());
    }
    let current_id = old
        .as_ref()
        .and_then(|raw| serde_json::from_str::<Value>(raw).ok())
        .and_then(|doc| doc["id"].as_str().map(str::to_owned));
    if current_id.as_ref().is_some_and(|existing| existing != id)
        || path_id(&tx, &path.to_string_lossy())?.is_some_and(|existing| existing != *id)
        || builtin_at(&path)?.is_some_and(|existing| existing != id)
    {
        return Err("已有插件须沿用原 ID".into());
    }
    for (other, plugin) in scanned_plugins(&tx)? {
        if other != path && plugin.is_ok_and(|plugin| plugin.manifest.id == *id) {
            return Err(format!("插件 ID 已用于 {}", other.display()));
        }
    }
    let registered: Option<String> = tx
        .query_row("SELECT path FROM plugin_paths WHERE id = ?1", [id], |row| {
            row.get(0)
        })
        .optional()
        .map_err(error)?;
    if registered
        .as_ref()
        .is_some_and(|other| !other.eq_ignore_ascii_case(&path.to_string_lossy()))
    {
        return Err(format!("插件 ID 已用于 {}", registered.unwrap_or_default()));
    }
    let bytes = serde_json::to_vec_pretty(&manifest).map_err(error)?;
    if bytes.len() > 128 * 1024 {
        return Err("Manifest 超过 128 KiB".into());
    }
    if let Some(raw) = layout_value(&tx, "order")? {
        if let Ok(mut order) = serde_json::from_str::<Vec<String>>(&raw) {
            for value in &mut order {
                if *value == path.to_string_lossy() {
                    *value = id.clone();
                }
            }
            set_layout(&tx, "order", &serde_json::to_string(&order).map_err(error)?)?;
        }
    }
    if let Some(old) = &old {
        atomic(&path, "manifest.json.bak", old.as_bytes())?;
    }
    if current_source(&path)? != expected {
        return Err("Manifest 已在外部修改，请重新加载配置".into());
    }
    atomic(&path, "manifest.json", &bytes)?;
    tx.execute("DELETE FROM plugin_manifests WHERE id = ?1", [id])
        .map_err(error)?;
    tx.commit().map_err(error)?;
    Ok(json!({ "id": id }))
}

pub fn missing(path: &Path, manifest: &Manifest) -> Vec<String> {
    let mut result: Vec<_> = manifest
        .requirements
        .iter()
        .filter(|file| contained(path, file).is_err())
        .cloned()
        .collect();
    if let Some(start) = start_entry(manifest) {
        if let Err(message) = resolve_entry(path, start, true) {
            result.push(message);
        }
    } else if let Some(item) = crate::tts::by_id(&manifest.id) {
        if let Some(message) = item.missing(path) {
            result.push(message.into());
        }
    }
    result
}

pub fn requirements(db: &Connection, id: &str) -> Result<Value> {
    let (path, manifest) = configured(db, id)?;
    Ok(
        json!({ "missing": missing(&path, &manifest), "actions": manifest.actions.keys().collect::<Vec<_>>(), "web": manifest.web, "hasStart": start_entry(&manifest).is_some() || reserved(id) }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paired_web_scripts_are_discovered_with_port_placeholders() {
        let path = std::env::temp_dir().join(format!("baigong-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&path).unwrap();
        for script in ["启动WebUI", "环境检查", "环境安装", "综合"] {
            for extension in ["bat", "ps1"] {
                fs::write(path.join(format!("demo_{script}.{extension}")), "").unwrap();
            }
        }
        let manifest = standard_manifest(&path).unwrap().unwrap();
        assert_eq!(manifest.id, "demo");
        assert!(manifest.web.is_none());
        assert!(start_entry(&manifest)
            .unwrap()
            .args
            .iter()
            .any(|arg| arg == "{port}"));
        assert!(is_terminal(&manifest.actions["menu"]));
        fs::remove_file(path.join("demo_环境检查.ps1")).unwrap();
        assert!(standard_manifest(&path).err().unwrap().contains("环境检查"));
        fs::remove_dir_all(path).unwrap();
    }

    #[test]
    fn paired_scripts_are_discovered_in_the_script_directory() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path();
        let operations = path.join("script");
        fs::create_dir(&operations).unwrap();
        fs::write(path.join("demo_综合.bat"), "").unwrap();
        fs::write(operations.join("demo_综合.ps1"), "").unwrap();
        for extension in ["bat", "ps1"] {
            for role in ["启动", "环境检查", "环境安装"] {
                fs::write(operations.join(format!("demo_{role}.{extension}")), "").unwrap();
            }
        }
        let manifest = standard_manifest(path).unwrap().unwrap();
        assert_eq!(manifest.actions["start"].path, "script/demo_启动.bat");
        assert_eq!(manifest.actions["menu"].path, "demo_综合.bat");
    }
}
