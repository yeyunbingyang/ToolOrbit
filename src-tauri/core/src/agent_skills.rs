use super::*;
use std::io::{Read, Write};
use std::sync::OnceLock;
use toml_edit::{ArrayOfTables, DocumentMut, Item, Table};

pub fn home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").map(PathBuf::from)
}

pub fn profile(db: &Connection, client: &str) -> Option<PathBuf> {
    let (variable, folder) = match client {
        "codex" => ("CODEX_HOME", ".codex"),
        "claude" => ("CLAUDE_CONFIG_DIR", ".claude"),
        _ => return None,
    };
    db.query_row(
        "SELECT path FROM skill_agent_profiles WHERE client = ?1",
        [client],
        |row| row.get::<_, String>(0),
    )
    .ok()
    .map(PathBuf::from)
    .or_else(|| std::env::var_os(variable).map(PathBuf::from))
    .or_else(|| home().map(|path| path.join(folder)))
}

pub fn config_path(profile: &Path, client: &str) -> PathBuf {
    profile.join(if client == "codex" {
        "config.toml"
    } else {
        "settings.json"
    })
}

pub fn claude_supports_toggle() -> bool {
    static SUPPORTED: OnceLock<bool> = OnceLock::new();
    *SUPPORTED.get_or_init(|| {
        let mut roots = std::env::var_os("PATH")
            .map(|value| std::env::split_paths(&value).collect::<Vec<_>>())
            .unwrap_or_default();
        if let Some(home) = home() {
            roots.push(home.join(".local/bin"));
        }
        roots.iter().any(|root| {
            [
                "claude.exe",
                "node_modules/@anthropic-ai/claude-code/bin/claude.exe",
            ]
            .iter()
            .any(|name| {
                let Ok(mut file) = fs::File::open(root.join(name)) else {
                    return false;
                };
                // 同时兼容原生安装及 npm 启动器对应的原生二进制文件。
                let marker = b"skillOverrides";
                let mut buffer = vec![0; 65536 + marker.len()];
                let mut prefix = 0;
                while let Ok(count) = file.read(&mut buffer[prefix..]) {
                    if count == 0 {
                        break;
                    }
                    let end = prefix + count;
                    if buffer[..end]
                        .windows(marker.len())
                        .any(|chunk| chunk == marker)
                    {
                        return true;
                    }
                    prefix = end.min(marker.len() - 1);
                    buffer.copy_within(end - prefix..end, 0);
                }
                false
            })
        })
    })
}

pub fn read_settings(path: &Path) -> Result<Option<String>> {
    match fs::symlink_metadata(path) {
        Ok(meta)
            if meta.is_file()
                && meta.file_attributes() & 0x400 == 0
                && meta.len() <= 4 * 1024 * 1024 =>
        {
            fs::read_to_string(path).map(Some).map_err(error)
        }
        Ok(_) => Err("客户端配置须为 4 MiB 以内的普通文件".into()),
        Err(failure) if failure.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(failure) => Err(error(failure)),
    }
}

fn same_path(value: &str, path: &Path) -> bool {
    value
        .replace('/', "\\")
        .eq_ignore_ascii_case(&path.to_string_lossy().replace('/', "\\"))
}

pub enum Settings {
    Codex(DocumentMut),
    Claude(Value),
}

impl Settings {
    pub fn parse(client: &str, raw: Option<&str>) -> Result<Self> {
        if client == "codex" {
            let doc = raw
                .unwrap_or("")
                .parse::<DocumentMut>()
                .map_err(|_| "Codex 配置格式无效")?;
            if let Some(skills) = doc.get("skills") {
                let table = skills.as_table_like().ok_or("Codex 技能配置格式无效")?;
                if table.get("config").is_some_and(|item| {
                    item.as_array_of_tables().is_none() && item.as_array().is_none()
                }) {
                    return Err("Codex 技能规则格式无效".into());
                }
            }
            Ok(Self::Codex(doc))
        } else {
            let doc: Value = serde_json::from_str(raw.unwrap_or("{}"))
                .map_err(|_| "Claude Code 配置格式无效")?;
            if !doc.is_object()
                || doc
                    .get("skillOverrides")
                    .is_some_and(|value| !value.is_object())
            {
                return Err("Claude Code 技能规则格式无效".into());
            }
            Ok(Self::Claude(doc))
        }
    }

    pub fn status(&self, name: &str, file: &Path) -> String {
        match self {
            Self::Codex(doc) => {
                let rules = doc
                    .get("skills")
                    .and_then(Item::as_table_like)
                    .and_then(|table| table.get("config"));
                let tables: Vec<&dyn toml_edit::TableLike> = match rules {
                    Some(item) if item.is_array_of_tables() => item
                        .as_array_of_tables()
                        .unwrap()
                        .iter()
                        .map(|table| table as &dyn toml_edit::TableLike)
                        .collect(),
                    Some(item) if item.is_array() => item
                        .as_array()
                        .unwrap()
                        .iter()
                        .filter_map(|value| value.as_inline_table())
                        .map(|table| table as &dyn toml_edit::TableLike)
                        .collect(),
                    _ => Vec::new(),
                };
                let rule = tables.iter().rev().find(|rule| {
                    rule.get("path")
                        .and_then(Item::as_str)
                        .is_some_and(|path| same_path(path, file))
                        || rule.get("name").and_then(Item::as_str) == Some(name)
                });
                if rule
                    .and_then(|rule| rule.get("enabled"))
                    .and_then(Item::as_bool)
                    == Some(false)
                {
                    "off"
                } else {
                    "on"
                }
                .into()
            }
            Self::Claude(doc) => doc["skillOverrides"][name].as_str().unwrap_or("on").into(),
        }
    }

    pub fn update(mut self, name: &str, file: &Path, enabled: bool) -> Result<String> {
        match &mut self {
            Self::Codex(doc) => {
                if !doc.contains_key("skills") {
                    doc["skills"] = Item::Table(Table::new());
                }
                let skills = doc["skills"]
                    .as_table_like_mut()
                    .ok_or("Codex 技能配置格式无效")?;
                if skills.get("config").is_none() {
                    skills.insert("config", Item::ArrayOfTables(ArrayOfTables::new()));
                }
                let rules = skills.get_mut("config").ok_or("Codex 技能规则不存在")?;
                let path = file.to_string_lossy().replace('\\', "/");
                if let Some(array) = rules.as_array_of_tables_mut() {
                    array.retain(|rule| {
                        !rule
                            .get("path")
                            .and_then(Item::as_str)
                            .is_some_and(|value| same_path(value, file))
                    });
                    let mut rule = Table::new();
                    rule["path"] = toml_edit::value(path);
                    rule["enabled"] = toml_edit::value(enabled);
                    array.push(rule);
                } else if let Some(array) = rules.as_array_mut() {
                    array.retain(|rule| {
                        !rule
                            .as_inline_table()
                            .and_then(|table| table.get("path"))
                            .and_then(toml_edit::Value::as_str)
                            .is_some_and(|value| same_path(value, file))
                    });
                    let mut rule = toml_edit::InlineTable::new();
                    rule.insert("path", path.into());
                    rule.insert("enabled", enabled.into());
                    array.push(rule);
                } else {
                    return Err("Codex 技能规则格式无效".into());
                }
                Ok(doc.to_string())
            }
            Self::Claude(doc) => {
                if doc.get("skillOverrides").is_none() {
                    doc["skillOverrides"] = json!({});
                }
                doc["skillOverrides"][name] = json!(if enabled { "on" } else { "off" });
                serde_json::to_string_pretty(doc)
                    .map_err(error)
                    .map(|text| text + "\n")
            }
        }
    }
}

pub fn write_settings(path: &Path, original: Option<&str>, updated: &str) -> Result<()> {
    let parent = path.parent().ok_or("客户端配置目录无效")?;
    let mut draft = tempfile::NamedTempFile::new_in(parent).map_err(error)?;
    draft.write_all(updated.as_bytes()).map_err(error)?;
    draft.as_file().sync_all().map_err(error)?;
    if read_settings(path)?.as_deref() != original {
        return Err("客户端配置已变化，请刷新后重试".into());
    }
    if original.is_some() {
        draft.persist(path).map_err(error)?;
    } else {
        draft.persist_noclobber(path).map_err(error)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codex_path_switch_overrides_name_rule_without_changing_other_locations() {
        let original =
            "# 保留此注释\n[skills]\n[[skills.config]]\nname = '共享'\nenabled = false\n";
        let path = Path::new("C:/skills/共享/SKILL.md");
        let other = Path::new("D:/skills/共享/SKILL.md");
        let updated = Settings::parse("codex", Some(original))
            .unwrap()
            .update("共享", path, true)
            .unwrap();
        let parsed = Settings::parse("codex", Some(&updated)).unwrap();
        assert!(updated.contains("# 保留此注释"));
        assert_eq!(parsed.status("共享", path), "on");
        assert_eq!(parsed.status("共享", other), "off");
    }

    #[test]
    fn claude_switch_preserves_other_settings_and_rejects_stale_writes() {
        let temp = tempfile::tempdir().unwrap();
        let target = temp.path().join("settings.json");
        let original =
            r#"{"skillOverrides":{"other":"name-only"},"permissions":{"deny":["Read"]}}"#;
        let result = Settings::parse("claude", Some(original))
            .unwrap()
            .update("sample", Path::new(""), false)
            .unwrap();
        fs::write(&target, original).unwrap();
        write_settings(&target, Some(original), &result).unwrap();
        assert!(write_settings(&target, Some(original), &result).is_err());
        let data: Value = serde_json::from_str(&fs::read_to_string(target).unwrap()).unwrap();
        assert_eq!(data["permissions"]["deny"][0], "Read");
        assert_eq!(data["skillOverrides"]["other"], "name-only");
        assert_eq!(data["skillOverrides"]["sample"], "off");
    }
}
