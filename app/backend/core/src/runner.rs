use crate::{
    catalog::{self, error, local_path, lookup},
    core::Result, plugin_ports,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    ffi::OsStr,
    fs::{self, File},
    io::{Read, Seek, SeekFrom, Write},
    os::windows::{ffi::OsStrExt, fs::MetadataExt, io::AsRawHandle, process::CommandExt},
    path::{Path, PathBuf},
    process::Command,
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, SetHandleInformation, FILETIME, HANDLE, HANDLE_FLAG_INHERIT, HWND},
    Storage::FileSystem::{
        GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW, VS_FIXEDFILEINFO,
    },
    System::{
        Console::{
            AttachConsole, FreeConsole, GenerateConsoleCtrlEvent, SetConsoleCtrlHandler,
            CTRL_BREAK_EVENT,
        },
        JobObjects::*,
        Threading::*,
    },
    UI::WindowsAndMessaging::{
        EnumWindows, GetWindowThreadProcessId, PostMessageW, SW_HIDE, WM_CLOSE,
    },
};

const LOG_BYTES: u64 = 96 * 1024;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub resource_id: String,
    pub name: String,
    pub adapter: String,
    #[serde(default)]
    pub entry: String,
    #[serde(default)]
    pub runtime: String,
    #[serde(default)]
    pub directory: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub ready_url: String,
    #[serde(default)]
    pub interactive: bool,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Spec {
    pub(crate) label: String,
    pub(crate) program: String,
    pub(crate) args: Vec<String>,
    pub(crate) directory: String,
    interactive: bool,
    ready_url: String,
    url: Option<String>,
    pub(crate) batch_line: Option<String>,
    #[serde(default)]
    plugin_data: Option<String>,
    #[serde(default)]
    permissions: Vec<String>,
    #[serde(default)]
    web_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    web_port_note: Option<String>,
    #[serde(default)]
    launch_options: crate::tts::Options,
    #[serde(default)]
    terminal: bool,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Action {
    List,
    Save {
        id: Option<String>,
        profile: Profile,
    },
    Remove {
        id: String,
    },
    Inspect {
        id: String,
    },
    InspectPlugin {
        id: String,
        options: crate::tts::Options,
    },
    InspectPluginAction {
        id: String,
        role: String,
    },
    OpenWeb {
        id: String,
    },
    PluginWebAddress {
        id: String,
    },
    CheckPlugin {
        id: String,
    },
    InspectPluginPort {
        id: String,
    },
    EnsurePlugin {
        id: String,
        #[serde(default, rename = "plannedPort")]
        planned_port: Option<u16>,
        options: crate::tts::Options,
    },
    RestartManagedPlugin {
        id: String,
    },
    Start {
        id: String,
        confirmed: Spec,
    },
    Stop {
        id: String,
        force: bool,
    },
    Logs {
        id: String,
    },
    Scan {
        path: String,
        #[serde(default)]
        exe_only: bool,
    },
    Probe {
        path: String,
    },
}

fn connection(data: &Path) -> Result<Connection> {
    let db = catalog::connect(data)?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS launch_profiles (
            id TEXT PRIMARY KEY, resource_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
            profile TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS process_runs (
            id TEXT PRIMARY KEY, target TEXT NOT NULL, spec TEXT NOT NULL, started INTEGER NOT NULL,
            state TEXT NOT NULL, pid INTEGER, created INTEGER, supervisor INTEGER, supervisor_created INTEGER,
            exit_code INTEGER, control INTEGER NOT NULL DEFAULT 0, detail TEXT
         );
         CREATE UNIQUE INDEX IF NOT EXISTS running_target ON process_runs(target)
            WHERE state IN ('starting', 'running', 'stopping');",
    ).map_err(error)?;
    Ok(db)
}

pub fn plugin_for_target(data: &Path, target: &str) -> Result<Option<String>> {
    fn parse(target: &str) -> Option<String> {
        if let Some(id) = target.strip_prefix("plugin:") {
            return (!id.is_empty()).then(|| id.to_owned());
        }
        let action = target.strip_prefix("plugin-action:")?;
        let (_, id) = action.split_once(':')?;
        (!id.is_empty()).then(|| id.to_owned())
    }
    if let Some(id) = parse(target) { return Ok(Some(id)); }
    let db = connection(data)?;
    let stored: Option<String> = db.query_row("SELECT target FROM process_runs WHERE id = ?1", [target], |row| row.get(0)).optional().map_err(error)?;
    Ok(stored.as_deref().and_then(parse))
}

#[derive(Deserialize, Serialize)]
pub struct SavedProfile {
    resource: catalog::Draft,
    profile: Profile,
}

pub fn backup_profiles(data: &Path) -> Result<Vec<SavedProfile>> {
    let db = connection(data)?;
    let mut query = db
        .prepare(
            "SELECT entries.draft, launch_profiles.profile FROM launch_profiles
         JOIN entries ON entries.id = launch_profiles.resource_id ORDER BY launch_profiles.rowid",
        )
        .map_err(error)?;
    let rows = query
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(error)?;
    rows.map(|row| {
        let (resource, profile) = row.map_err(error)?;
        Ok(SavedProfile {
            resource: serde_json::from_str(&resource).map_err(error)?,
            profile: serde_json::from_str(&profile).map_err(error)?,
        })
    })
    .collect()
}

pub fn restore_profiles(data: &Path, profiles: Vec<SavedProfile>) -> Result<()> {
    let mut db = connection(data)?;
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(error)?;
    for SavedProfile {
        resource,
        mut profile,
    } in profiles
    {
        let Some(id) = catalog::matching_id(&tx, resource)? else {
            continue;
        };
        profile.resource_id = id;
        let raw = serde_json::to_string(&profile).map_err(error)?;
        tx.execute(
            "INSERT INTO launch_profiles
            SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM launch_profiles WHERE profile = ?3)",
            params![
                uuid::Uuid::new_v4().simple().to_string(),
                profile.resource_id,
                raw
            ],
        )
        .map_err(error)?;
    }
    tx.commit().map_err(error)
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

fn as_file(value: &str) -> Result<String> {
    let path = local_path(value)?;
    if !path.is_file() {
        return Err(format!("文件不可访问：{}", path.display()));
    }
    Ok(path.to_string_lossy().into_owned())
}

fn system_program(name: &str) -> Result<String> {
    let root = std::env::var_os("SystemRoot").ok_or("无法定位 Windows 系统目录")?;
    as_file(
        &PathBuf::from(root)
            .join("System32")
            .join(name)
            .to_string_lossy(),
    )
}

fn resolve(db: &Connection, id: &str) -> Result<Spec> {
    if let Some((role, key)) = id
        .strip_prefix("plugin-action:")
        .and_then(|id| id.split_once(':'))
    {
        return resolve_plugin_action(db, key, role);
    }
    if let Some(key) = id.strip_prefix("plugin:") {
        return resolve_plugin(db, key, crate::tts::Options::default(), None);
    }
    let stored: Option<String> = db
        .query_row(
            "SELECT profile FROM launch_profiles WHERE id = ?1",
            [id],
            |row| row.get(0),
        )
        .optional()
        .map_err(error)?;
    let profile: Profile = match stored {
        Some(raw) => serde_json::from_str(&raw).map_err(error)?,
        None => {
            let resource = lookup(db, id)?;
            let extension = Path::new(&resource.location)
                .extension()
                .and_then(OsStr::to_str)
                .unwrap_or("")
                .to_ascii_lowercase();
            let adapter = if resource.kind == "web" {
                "url"
            } else {
                match extension.as_str() {
                    "exe" => "exe",
                    "bat" | "cmd" => "batch",
                    "ps1" => "powershell",
                    "lnk" => "shortcut",
                    _ => return Err("请先到开发者或项目页配置启动入口和运行时".into()),
                }
            };
            Profile {
                resource_id: id.into(),
                name: resource.name,
                adapter: adapter.into(),
                entry: resource.location,
                runtime: String::new(),
                directory: String::new(),
                args: vec![],
                ready_url: String::new(),
                interactive: false,
            }
        }
    };
    resolve_profile(db, profile)
}

fn resolve_profile(db: &Connection, profile: Profile) -> Result<Spec> {
    let resource = lookup(db, &profile.resource_id)?;
    resolve_with_resource(profile, resource)
}

fn active_plugin_ports(db: &Connection) -> Result<std::collections::HashSet<u16>> {
    clean_stale(db)?;
    let mut query = db
        .prepare(
            "SELECT target, json_extract(spec, '$.webUrl') FROM process_runs
             WHERE target LIKE 'plugin:%' AND state IN ('starting', 'running', 'stopping')",
        )
        .map_err(error)?;
    let rows = query
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?))
        })
        .map_err(error)?;
    let mut ports = std::collections::HashSet::new();
    for row in rows {
        let (target, url) = row.map_err(error)?;
        if let Some(port) = url
            .as_deref()
            .and_then(|url| reqwest::Url::parse(url).ok())
            .and_then(|url| url.port())
        {
            ports.extend(crate::tts::plugin_port_block(
                target.trim_start_matches("plugin:"),
                port,
            ));
        }
    }
    Ok(ports)
}

pub(crate) fn reserved_plugin_ports(data: &Path) -> Result<std::collections::HashSet<u16>> {
    active_plugin_ports(&connection(data)?)
}

fn preferred_web_port(id: &str, manifest: &crate::assets::Manifest) -> Option<Option<u16>> {
    if crate::assets::config::start_entry(manifest).is_none() {
        if let Some(builtin) = crate::tts::by_id(id) {
            return Some(Some(builtin.port));
        }
    }
    manifest.web.as_ref().map(|web| web.port)
}

fn select_plugin_port(
    db: &Connection,
    id: &str,
    preferred: Option<u16>,
    planned: Option<u16>,
    rejected: Option<u16>,
) -> Result<u16> {
    let active = active_plugin_ports(db)?;
    let dynamic = plugin_ports::dynamic_tcp_ports();
    let valid_plan = planned.filter(|port| plugin_ports::candidates(id, preferred).any(|candidate| candidate == *port));
    valid_plan.into_iter().chain(plugin_ports::candidates(id, preferred))
        .find(|port| Some(*port) != rejected && plugin_ports::available(id, *port, dynamic.as_ref(), &active))
        .ok_or_else(|| "插件首选端口及 28780–28799 备用端口均不可用".into())
}

fn port_from_spec(spec: &Spec) -> Option<u16> {
    reqwest::Url::parse(spec.web_url.as_deref()?).ok()?.port()
}

fn inspect_plugin_port(db: &Connection, id: &str) -> Result<Option<u16>> {
    if let Some((_, spec)) = current_run(db, &format!("plugin:{id}"))? {
        return Ok(port_from_spec(&spec));
    }
    let (_, manifest) = crate::assets::config::configured(db, id)?;
    preferred_web_port(id, &manifest)
        .map(|preferred| select_plugin_port(db, id, preferred, None, None))
        .transpose()
}

fn resolve_plugin(
    db: &Connection,
    id: &str,
    mut options: crate::tts::Options,
    port: Option<u16>,
) -> Result<Spec> {
    let (directory, manifest) = crate::assets::config::configured(db, id)?;
    let start_action = crate::assets::config::start_entry(&manifest);
    let selected_port = |preferred| match port {
        Some(port) if plugin_ports::candidates(id, preferred).any(|candidate| candidate == port) => Ok(port),
        Some(_) => Err("启动配置已变化，请重新确认".to_owned()),
        None => select_plugin_port(db, id, preferred, None, None),
    };
    if let Some(builtin) = crate::tts::by_id(id).filter(|_| start_action.is_none()) {
        let directory = builtin.directory()?;
        if let Some(message) = builtin.missing(&directory) {
            return Err(message.into());
        }
        if id == "index-tts" && !options.allow_download && !crate::tts::index_aux_ready(&directory)
        {
            return Err("IndexTTS 辅助模型尚未缓存。请准备模型，或确认允许本次下载。".into());
        }
        let port = selected_port(Some(builtin.port))?;
        let (program, args) = if id == "qwen3-tts" {
            if !crate::tts::MODELS.contains(&options.model.as_str()) {
                return Err("请选择有效的 Qwen3-TTS 模型".into());
            }
            let python = as_file(
                &directory
                    .join(".runtime/venv/Scripts/python.exe")
                    .to_string_lossy(),
            )?;
            let mut args = vec![as_file(
                &directory.join("guide/launch_tutorial.py").to_string_lossy(),
            )?];
            args.extend([
                format!("Qwen/Qwen3-TTS-12Hz-{}", options.model),
                "--ip".into(),
                "127.0.0.1".into(),
                "--port".into(),
                port.to_string(),
                "--no-flash-attn".into(),
            ]);
            (python, args)
        } else {
            let entry = as_file(&directory.join("script/launch-webui.ps1").to_string_lossy())?;
            let mut args: Vec<String> = [
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
            ]
            .into_iter()
            .map(str::to_owned)
            .collect();
            args.extend([
                entry,
                "-HostAddress".into(),
                "127.0.0.1".into(),
                "-Port".into(),
                port.to_string(),
                "-NoBrowser".into(),
            ]);
            if id == "gpt-sovits" {
                args.push("-NoAutoPort".into());
            }
            (
                system_program("WindowsPowerShell\\v1.0\\powershell.exe")?,
                args,
            )
        };
        let url = format!("http://127.0.0.1:{port}/");
        return Ok(Spec {
            label: builtin.name.into(),
            program,
            args,
            directory: directory.to_string_lossy().into_owned(),
            interactive: false,
            ready_url: url.clone(),
            url: None,
            batch_line: None,
            plugin_data: Some(id.into()),
            permissions: vec!["在本机运行语音服务".into()],
            web_url: Some(url),
            web_port_note: None,
            launch_options: options,
            terminal: false,
        });
    }
    let missing = crate::assets::config::missing(&directory, &manifest);
    if !missing.is_empty() {
        return Err(format!("环境待准备：{}", missing.join("、")));
    }
    let action = start_action.cloned().ok_or("尚未配置启动脚本")?;
    let (entry, working, runtime) =
        crate::assets::config::resolve_entry(&directory, &action, true)?;
    if options.parameter_schema.as_deref().is_some_and(|schema| schema != action.parameters) {
        return Err("启动参数已变化，请重新打开选择器".into());
    }
    crate::assets::config::resolve_parameters(&action.parameters, &mut options, id)?;
    let mut args = action.args.clone();
    let mut ready_url = String::new();
    let mut web_url = None;
    if manifest.web.is_none() && args.iter().any(|arg| arg.contains("{port}")) {
        return Err("请先在脚本配置中启用托管 WebUI 并核对页面路径".into());
    }
    if let Some(web) = manifest.web.clone() {
        let port = selected_port(web.port)?;
        for arg in &mut args {
            *arg = arg
                .replace("{port}", &port.to_string())
                .replace("{host}", "127.0.0.1");
        }
        ready_url = format!("http://127.0.0.1:{port}{}", web.health_path);
        web_url = Some(format!("http://127.0.0.1:{port}{}", web.open_path));
    }
    for parameter in &action.parameters {
        args.extend([parameter.flag.clone(), options.parameters[&parameter.id].clone()]);
    }
    options.parameter_schema = None;
    let mut spec = resolve_with_resource(
        Profile {
            resource_id: id.into(),
            name: manifest.name.clone(),
            adapter: action.kind.clone(),
            entry,
            runtime,
            directory: working,
            args,
            ready_url,
            interactive: false,
        },
        catalog::Draft {
            name: manifest.name,
            kind: "project".into(),
            location: directory.to_string_lossy().into_owned(),
            category: String::new(),
            tags: vec![],
            notes: String::new(),
            favorite: false,
        },
    )?;
    spec.plugin_data = Some(id.into());
    spec.permissions = manifest.permissions;
    spec.web_url = web_url;
    spec.terminal = crate::assets::config::is_terminal(&action);
    spec.launch_options = options;
    Ok(spec)
}

fn resolve_plugin_action(db: &Connection, id: &str, role: &str) -> Result<Spec> {
    if !matches!(role, "prepare" | "check" | "menu") {
        return Err("无效的脚本用途".into());
    }
    let (directory, manifest) = crate::assets::config::configured(db, id)?;
    let action = manifest.actions.get(role).ok_or("尚未配置此操作")?;
    let (entry, working, runtime) = crate::assets::config::resolve_entry(&directory, action, true)?;
    let label = format!(
        "{} · {}",
        manifest.name,
        match role {
            "prepare" => "环境准备",
            "check" => "环境检查",
            _ => "交互菜单",
        }
    );
    let mut spec = resolve_with_resource(
        Profile {
            resource_id: id.into(),
            name: label.clone(),
            adapter: action.kind.clone(),
            entry,
            runtime,
            directory: working,
            args: action.args.clone(),
            ready_url: String::new(),
            interactive: false,
        },
        catalog::Draft {
            name: label,
            kind: "project".into(),
            location: directory.to_string_lossy().into_owned(),
            category: String::new(),
            tags: vec![],
            notes: String::new(),
            favorite: false,
        },
    )?;
    spec.plugin_data = Some(id.into());
    spec.permissions = manifest.permissions;
    spec.terminal = crate::assets::config::is_terminal(action);
    spec.launch_options.allow_download = role == "prepare" || role == "menu";
    Ok(spec)
}

fn resolve_with_resource(profile: Profile, resource: catalog::Draft) -> Result<Spec> {
    let Profile {
        name,
        adapter,
        entry,
        runtime,
        directory,
        args,
        ready_url,
        interactive,
        ..
    } = profile;
    if name.trim().is_empty()
        || args.len() > 64
        || args
            .iter()
            .any(|arg| arg.contains('\0') || arg.len() > 4096)
    {
        return Err("请输入配置名称，并检查启动参数".into());
    }
    if adapter == "url" && resource.kind == "web" {
        return Ok(Spec {
            label: name,
            program: system_program("rundll32.exe")?,
            args: vec![
                "url.dll,FileProtocolHandler".into(),
                resource.location.clone(),
            ],
            directory: String::new(),
            interactive: false,
            ready_url: String::new(),
            url: Some(resource.location),
            batch_line: None,
            plugin_data: None,
            permissions: vec![],
            web_url: None,
            web_port_note: None,
            launch_options: crate::tts::Options::default(),
            terminal: false,
        });
    }
    if !matches!(resource.kind.as_str(), "project" | "file") {
        return Err("此资源类型无法配置本机启动".into());
    }
    let resource_path = local_path(&resource.location)?;
    if resource.kind == "project" && !resource_path.is_dir() {
        return Err("项目目录不可访问".into());
    }
    if resource.kind == "file" && !resource_path.is_file() {
        return Err("登记文件不可访问".into());
    }
    let entry = if entry.trim().is_empty() {
        &resource.location
    } else {
        &entry
    };
    let entry = as_file(entry)?;
    let directory = if directory.trim().is_empty() {
        if resource.kind == "project" {
            resource_path
        } else {
            Path::new(&entry)
                .parent()
                .ok_or("无法定位工作目录")?
                .to_owned()
        }
    } else {
        local_path(&directory)?
    };
    if !directory.is_dir() {
        return Err("工作目录不可访问".into());
    }
    let extension = Path::new(&entry)
        .extension()
        .and_then(OsStr::to_str)
        .unwrap_or("")
        .to_ascii_lowercase();
    let mut arguments = Vec::new();
    let mut batch_line = None;
    let mut shortcut = false;
    let program = match adapter.as_str() {
        "exe" if extension == "exe" => entry.clone(),
        "shortcut" if extension == "lnk" && args.is_empty() => {
            shortcut = true;
            arguments.push(entry.clone());
            system_program("explorer.exe").or_else(|_| {
                let windows = std::env::var_os("SystemRoot").ok_or("无法定位 Windows 系统目录")?;
                as_file(
                    &PathBuf::from(windows)
                        .join("explorer.exe")
                        .to_string_lossy(),
                )
            })?
        }
        "batch" if matches!(extension.as_str(), "bat" | "cmd") => {
            if std::iter::once(&entry).chain(&args).any(|value| {
                value.contains(['\r', '\n', '"', '%', '!', '^', '&', '|', '<', '>', '(', ')'])
            }) {
                return Err("批处理入口和参数含 CMD 控制字符，请改用无控制字符的路径或参数".into());
            }
            let command = std::iter::once(&entry)
                .chain(&args)
                .map(|arg| format!("\"{arg}\""))
                .collect::<Vec<_>>()
                .join(" ");
            batch_line = Some(format!("/d /v:off /s /c \"{command}\""));
            system_program("cmd.exe")?
        }
        "powershell" if extension == "ps1" => {
            arguments.extend(["-NoProfile".into(), "-File".into(), entry.clone()]);
            system_program("WindowsPowerShell\\v1.0\\powershell.exe")?
        }
        "python" | "node" | "dotnet" => {
            arguments.push(entry.clone());
            let executable = as_file(&runtime)?;
            if !executable.to_ascii_lowercase().ends_with(".exe") {
                return Err("运行时需指向实际的 EXE".into());
            }
            executable
        }
        _ => return Err("启动适配器与入口类型不符".into()),
    };
    if batch_line.is_none() {
        arguments.extend(args);
    }
    let ready_url = if ready_url.trim().is_empty() {
        String::new()
    } else {
        let url = reqwest::Url::parse(&ready_url).map_err(error)?;
        if url.scheme() != "http"
            || !matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"))
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return Err("就绪地址须为本机 HTTP 地址".into());
        }
        url.to_string()
    };
    Ok(Spec {
        label: name.trim().into(),
        program,
        args: arguments,
        directory: directory.to_string_lossy().into_owned(),
        interactive,
        ready_url,
        url: shortcut.then_some(entry),
        batch_line,
        plugin_data: None,
        permissions: vec![],
        web_url: None,
        web_port_note: None,
        launch_options: crate::tts::Options::default(),
        terminal: false,
    })
}

fn clean_stale(db: &Connection) -> Result<()> {
    let mut statement = db
        .prepare(
            "SELECT id, supervisor, supervisor_created, started FROM process_runs
         WHERE state IN ('starting', 'running', 'stopping')",
        )
        .map_err(error)?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<u32>>(1)?,
                row.get::<_, Option<i64>>(2)?,
                row.get::<_, i64>(3)?,
            ))
        })
        .map_err(error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(error)?;
    for (id, supervisor, created, started) in rows {
        let stale = match supervisor.zip(created) {
            Some((pid, timestamp)) => identity(pid) != Some(timestamp),
            None => now() - started > 15,
        };
        if stale {
            db.execute(
                "UPDATE process_runs SET state = 'lost', detail = '运行进程已退出或身份已变化'
                WHERE id = ?1 AND supervisor IS ?2 AND supervisor_created IS ?3
                  AND state IN ('starting', 'running', 'stopping')",
                params![id, supervisor, created],
            )
            .map_err(error)?;
        }
    }
    Ok(())
}

fn list(db: &Connection) -> Result<Value> {
    clean_stale(db)?;
    let mut profiles = db
        .prepare("SELECT id, profile FROM launch_profiles ORDER BY rowid")
        .map_err(error)?;
    let profiles = profiles
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(error)?
        .map(|row| -> Result<Value> {
            let (id, raw) = row.map_err(error)?;
            let profile: Profile = serde_json::from_str(&raw).map_err(error)?;
            Ok(json!({ "id": id, "profile": profile }))
        })
        .collect::<Result<Vec<_>>>()?;
    let mut runs = db
        .prepare(
            "SELECT id, target, spec, started, state, pid, created, exit_code, control, detail
         FROM process_runs
         WHERE state IN ('starting', 'running', 'stopping')
            OR id IN (SELECT id FROM process_runs ORDER BY started DESC, rowid DESC LIMIT 200)
         ORDER BY started DESC, rowid DESC",
        )
        .map_err(error)?;
    let runs = runs.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?,
            row.get::<_, i64>(3)?, row.get::<_, String>(4)?, row.get::<_, Option<u32>>(5)?,
            row.get::<_, Option<i64>>(6)?, row.get::<_, Option<u32>>(7)?, row.get::<_, u32>(8)?,
            row.get::<_, Option<String>>(9)?))
    }).map_err(error)?.map(|row| -> Result<Value> {
        let (id, target, raw, started, state, pid, created, exit_code, control, detail) = row.map_err(error)?;
        let spec: Spec = serde_json::from_str(&raw).map_err(error)?;
        Ok(json!({ "id": id, "target": target, "label": spec.label, "started": started, "state": state,
            "webReady": spec.web_url.is_some() && state == "running" && detail.as_deref() == Some("本机 Web 服务已就绪"),
            "pid": pid, "creationTime": created.map(|value| value.to_string()), "exitCode": exit_code,
            "canForce": control == 3 && state == "stopping", "detail": detail }))
    }).collect::<Result<Vec<_>>>()?;
    Ok(json!({ "profiles": profiles, "runs": runs }))
}

fn scan(path: &str, exe_only: bool) -> Result<Value> {
    let mut path = local_path(path)?;
    if exe_only && path.is_file() {
        path.pop();
    }
    if !path.is_dir() {
        return Err("扫描目录不可访问".into());
    }
    let mut pending = vec![path];
    let mut items = Vec::new();
    let mut visited = 0;
    while let Some(path) = pending.pop() {
        let Ok(entries) = fs::read_dir(path) else {
            continue;
        };
        for entry in entries.flatten() {
            visited += 1;
            if visited > 10_000 || items.len() >= 500 {
                return Ok(json!({ "entries": items, "truncated": true }));
            }
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            // 跳过链接和目录联接，避免越过用户指定的扫描目录。
            if meta.file_attributes() & 0x400 != 0 {
                continue;
            }
            if meta.is_dir() {
                pending.push(path);
                continue;
            }
            let extension = path
                .extension()
                .and_then(OsStr::to_str)
                .unwrap_or("")
                .to_ascii_lowercase();
            let supported = if exe_only {
                extension == "exe"
            } else {
                matches!(
                    extension.as_str(),
                    "exe" | "lnk" | "cmd" | "bat" | "ps1" | "py" | "js" | "mjs" | "cjs" | "dll"
                )
            };
            if meta.is_file() && supported {
                items.push(json!({ "location": path, "name": path.file_stem().unwrap_or_default().to_string_lossy(), "kind": "file" }));
            }
        }
    }
    Ok(json!({ "entries": items, "truncated": false }))
}

fn resolve_confirmed(db: &Connection, id: &str, confirmed: Spec) -> Result<Spec> {
    let plugin = id.strip_prefix("plugin:");
    let port = confirmed
        .web_url
        .as_deref()
        .and_then(|url| reqwest::Url::parse(url).ok())
        .and_then(|url| url.port());
    let spec = match plugin {
        Some(key) => resolve_plugin(db, key, confirmed.launch_options.clone(), port)?,
        None => resolve(db, id)?,
    };
    if spec != confirmed {
        return Err("启动配置已变化，请重新确认".into());
    }
    if let (Some(key), Some(port)) = (plugin, port) {
        if !plugin_ports::available(key, port, plugin_ports::dynamic_tcp_ports().as_ref(), &active_plugin_ports(db)?) {
            let mut changed = resolve_plugin(db, key, confirmed.launch_options, None)?;
            if let Some(next) = port_from_spec(&changed) {
                changed.web_port_note = Some(format!("预选端口 {port} 不可用，改用 {next}"));
            }
            return Ok(changed);
        }
    }
    Ok(spec)
}

fn start(db: &Connection, data: &Path, id: &str, confirmed: Spec) -> Result<Value> {
    start_with(db, data, id, || resolve_confirmed(db, id, confirmed))
}

fn start_with(
    db: &Connection,
    data: &Path,
    id: &str,
    resolve_spec: impl FnOnce() -> Result<Spec>,
) -> Result<Value> {
    let _guard = plugin_ports::START.lock().unwrap_or_else(|failure| failure.into_inner());
    let spec = resolve_spec()?;
    clean_stale(db)?;
    if let Some(key) = spec.plugin_data.as_deref() {
        let blocked: bool = db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM process_runs WHERE target IN (?1, ?2)
            AND state IN ('starting','running','stopping'))",
                params![
                    format!("plugin:{key}"),
                    format!("plugin-action:prepare:{key}")
                ],
                |row| row.get(0),
            )
            .map_err(error)?;
        if (id == format!("plugin:{key}") || id == format!("plugin-action:prepare:{key}"))
            && (blocked || crate::terminal::blocks_plugin(key))
        {
            return Err("该插件正在运行或准备环境".into());
        }
        if id == format!("plugin:{key}") {
            let check: Option<(String, Option<u32>)> = db
                .query_row(
                    "SELECT target, exit_code FROM process_runs WHERE target IN (?1, ?2)
                 AND state = 'exited' ORDER BY rowid DESC LIMIT 1",
                    params![
                        format!("plugin-action:check:{key}"),
                        format!("plugin-action:prepare:{key}")
                    ],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(error)?;
            if check.is_some_and(|(target, code)| {
                target.starts_with("plugin-action:check:") && code == Some(10)
            }) {
                return Err("最近一次检查发现环境缺项，准备完成后请重新检查".into());
            }
        }
    }
    if spec.terminal {
        return crate::terminal::open(data, id, &spec);
    }
    if id == "plugin:qwen3-tts" && Path::new(&spec.program).file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case("python.exe"))
    {
        let cache = data.join("plugin-data/qwen3-tts/cache");
        fs::create_dir_all(&cache).map_err(error)?;
        crate::tts::qwen_check(Path::new(&spec.program), Path::new(&spec.directory), &cache)?;
    }
    if spec.interactive || spec.url.is_some() {
        let mut command = Command::new(&spec.program);
        if let Some(raw) = &spec.batch_line {
            command.raw_arg(raw);
        } else {
            command.args(&spec.args);
        }
        if !spec.directory.is_empty() {
            command.current_dir(&spec.directory);
        }
        command.creation_flags(if spec.interactive {
            CREATE_NEW_CONSOLE
        } else {
            CREATE_NO_WINDOW
        });
        command.spawn().map_err(error)?;
        db.execute(
            "UPDATE entries SET last_opened = unixepoch() WHERE id = ?1 OR id =
            (SELECT resource_id FROM launch_profiles WHERE id = ?1)",
            [id],
        )
        .map_err(error)?;
        return Ok(json!({ "external": true }));
    }
    clean_stale(db)?;
    let run = uuid::Uuid::new_v4().simple().to_string();
    let result = db.execute("INSERT INTO process_runs (id, target, spec, started, state) VALUES (?1, ?2, ?3, ?4, 'starting')",
        params![run, id, serde_json::to_string(&spec).map_err(error)?, now()]);
    match result {
        Err(rusqlite::Error::SqliteFailure(failure, _))
            if failure.code == rusqlite::ErrorCode::ConstraintViolation =>
        {
            return Err("该配置已有正在运行的实例".into())
        }
        other => {
            other.map_err(error)?;
        }
    }
    let exe = std::env::current_exe().map_err(error)?;
    if let Err(failure) = crate::pipe_protocol::start_detached(&exe, &format!("--supervise {run}"))
    {
        db.execute(
            "UPDATE process_runs SET state = 'failed', detail = ?1 WHERE id = ?2",
            params![failure.to_string(), run],
        )
        .map_err(error)?;
        return Err(error(failure));
    }
    Ok(json!({ "id": run, "external": false }))
}

fn tail(path: &Path) -> Result<String> {
    let mut file = match File::open(path) {
        Ok(file) => file,
        Err(failure) if failure.kind() == std::io::ErrorKind::NotFound => return Ok(String::new()),
        Err(failure) => return Err(error(failure)),
    };
    let offset = file
        .metadata()
        .map_err(error)?
        .len()
        .saturating_sub(LOG_BYTES);
    file.seek(SeekFrom::Start(offset)).map_err(error)?;
    let mut bytes = Vec::new();
    file.take(LOG_BYTES)
        .read_to_end(&mut bytes)
        .map_err(error)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn current_run(db: &Connection, target: &str) -> Result<Option<(String, Spec)>> {
    clean_stale(db)?;
    db.query_row(
        "SELECT id, spec FROM process_runs WHERE target = ?1 AND state IN ('starting','running','stopping')",
        [target],
        |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
    )
    .optional()
    .map_err(error)?
    .map(|(id, spec)| Ok((id, serde_json::from_str(&spec).map_err(error)?)))
    .transpose()
}

fn wait_for_run(db: &Connection, id: &str, web: bool, timeout: Duration) -> Result<Option<u32>> {
    let deadline = std::time::Instant::now() + timeout;
    loop {
        clean_stale(db)?;
        let (state, detail, code) = db
            .query_row(
                "SELECT state, detail, exit_code FROM process_runs WHERE id = ?1",
                [id],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, Option<String>>(1)?,
                        row.get::<_, Option<u32>>(2)?,
                    ))
                },
            )
            .map_err(error)?;
        if web && state == "running" && detail.as_deref() == Some("本机 Web 服务已就绪") {
            web_address(db, id)?;
            return Ok(None);
        }
        if !matches!(state.as_str(), "starting" | "running" | "stopping") {
            return if web {
                Err(format!(
                    "插件未就绪，{}（运行记录 {id}）",
                    detail.as_deref().unwrap_or("进程已退出")
                ))
            } else {
                Ok(code)
            };
        }
        if std::time::Instant::now() >= deadline {
            return Err(format!("等待插件操作超时，请查看运行日志（运行记录 {id}）"));
        }
        thread::sleep(Duration::from_millis(250));
    }
}

fn plugin_role(db: &Connection, data: &Path, id: &str, role: &str) -> Result<u32> {
    let target = format!("plugin-action:{role}:{id}");
    let run = if let Some((run, _)) = current_run(db, &target)? {
        run
    } else {
        let spec = resolve_plugin_action(db, id, role)?;
        if spec.terminal {
            return Err("此环境脚本需要交互，请从综合脚本执行".into());
        }
        start(db, data, &target, spec)?["id"]
            .as_str()
            .ok_or("环境脚本未创建运行记录")?
            .to_owned()
    };
    let timeout = Duration::from_secs(if role == "check" { 90 } else { 3600 });
    wait_for_run(db, &run, false, timeout)?.ok_or_else(|| "环境脚本异常退出，请查看运行日志".into())
}

fn plugin_lock(data: &Path, id: &str) -> std::sync::Arc<std::sync::Mutex<()>> {
    type Lock = std::sync::Weak<std::sync::Mutex<()>>;
    static LOCKS: std::sync::OnceLock<
        std::sync::Mutex<std::collections::HashMap<(PathBuf, String), Lock>>,
    > = std::sync::OnceLock::new();
    let mut locks = LOCKS
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    locks.retain(|_, lock| lock.strong_count() != 0);
    let entry = locks.entry((data.to_path_buf(), id.into())).or_default();
    entry.upgrade().unwrap_or_else(|| {
        let lock = std::sync::Arc::new(std::sync::Mutex::new(()));
        *entry = std::sync::Arc::downgrade(&lock);
        lock
    })
}

fn ensure_plugin(
    db: &Connection,
    data: &Path,
    id: &str,
    mut options: crate::tts::Options,
    planned_port: Option<u16>,
) -> Result<Value> {
    let target = format!("plugin:{id}");
    if let Some((run, spec)) = current_run(db, &target)? {
        if spec.web_url.is_some() {
            wait_for_run(db, &run, true, Duration::from_secs(3600))?;
        }
        return Ok(json!({ "id": run }));
    }
    let (directory, manifest) = crate::assets::config::configured(db, id)?;
    let parameters = crate::assets::config::start_entry(&manifest).map_or(&[][..], |entry| entry.parameters.as_slice());
    if options.parameter_schema.as_deref().is_some_and(|schema| schema != parameters)
        || (options.parameter_schema.is_none() && options.parameters.is_empty()
            && parameters.iter().any(|parameter| parameter.choices.len() > 1))
    {
        return Ok(json!({ "parameters": parameters }));
    }
    crate::assets::config::resolve_parameters(parameters, &mut options, id)?;
    options.parameter_schema = Some(parameters.to_vec());
    if id == "qwen3-tts" && !crate::tts::MODELS.contains(&options.model.as_str()) {
        return Err("请选择有效的 Qwen3-TTS 模型".into());
    }
    let needs_model = crate::tts::needs_model_download(id, &directory, &options.model);
    if needs_model && !options.allow_download {
        return Ok(json!({ "needsModel": true }));
    }
    if manifest.actions.contains_key("check") {
        let code = plugin_role(db, data, id, "check")?;
        let builtin = crate::tts::by_id(id);
        if code == 10 || (builtin.is_some() && code == 1) {
            if plugin_role(db, data, id, "prepare")? != 0 {
                return Err("环境准备失败，请查看运行日志".into());
            }
            if plugin_role(db, data, id, "check")? != 0 {
                return Err("环境复检未通过，请查看运行日志".into());
            }
        } else if code != 0 {
            return Err("环境检查失败，请查看运行日志".into());
        }
    }
    let preferred = preferred_web_port(id, &manifest);
    let mut rejected = None;
    loop {
        let mut selected = None;
        let result = start_with(db, data, &target, || {
            selected = preferred.map(|port| select_plugin_port(db, id, port, planned_port, rejected)).transpose()?;
            let mut spec = resolve_plugin(db, id, options.clone(), selected)?;
            if let Some(port) = selected {
                let original = rejected.or(planned_port).or(preferred.flatten());
                if let Some(original) = original.filter(|old| *old != port) {
                    spec.web_port_note = Some(format!("预选端口 {original} 不可用，改用 {port}"));
                }
            }
            Ok(spec)
        })?;
        let Some(port) = selected else { return Ok(result); };
        let run = result["id"].as_str().ok_or("插件未创建运行记录")?;
        match wait_for_run(db, run, true, Duration::from_secs(3600)) {
            Ok(_) => return Ok(json!({ "id": run, "external": false, "port": port, "plannedPort": planned_port })),
            Err(failure) => {
                let (state, exit_code): (String, Option<u32>) = db.query_row(
                    "SELECT state, exit_code FROM process_runs WHERE id = ?1", [run],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                ).map_err(error)?;
                let collision = exit_code == Some(plugin_ports::BIND_CONFLICT_EXIT)
                    || crate::tts::plugin_port_block(id, port).any(plugin_ports::bind_conflict);
                if rejected.is_some() || state != "exited" || !collision {
                    return Err(failure);
                }
                rejected = Some(port);
            }
        }
    }
}

pub fn dispatch_guarded(data: &Path, action: Action, token: Option<&str>) -> Result<Value> {
    let target = match &action {
        Action::InspectPlugin { id, .. } | Action::InspectPluginAction { id, .. }
        | Action::CheckPlugin { id } | Action::InspectPluginPort { id } | Action::EnsurePlugin { id, .. }
        | Action::RestartManagedPlugin { id } => Some(id.clone()),
        Action::Inspect { id } | Action::OpenWeb { id } | Action::PluginWebAddress { id }
        | Action::Start { id, .. } | Action::Stop { id, .. } | Action::Logs { id } => plugin_for_target(data, id)?,
        _ => None,
    };
    if let Some(id) = target { crate::privacy::require_access(data, token, &id)?; }
    let mut result = dispatch(data, action)?;
    if let Some(runs) = result.get_mut("runs").and_then(Value::as_array_mut) {
        let mut visible = Vec::new();
        for run in runs.drain(..) {
            let id = run["target"].as_str().unwrap_or("");
            match plugin_for_target(data, id)? {
                Some(plugin) if crate::privacy::require_access(data, token, &plugin).is_err() => {},
                _ => visible.push(run),
            }
        }
        *runs = visible;
    }
    Ok(result)
}

pub fn dispatch(data: &Path, action: Action) -> Result<Value> {
    if let Action::Scan { path, exe_only } = action {
        return scan(&path, exe_only);
    }
    if let Action::Probe { path } = action {
        let path = as_file(&path)?;
        return Ok(
            json!({ "path": path, "bytes": fs::metadata(&path).map_err(error)?.len(), "version": file_version(&path) }),
        );
    }
    let db = connection(data)?;
    match action {
        Action::List => list(&db),
        Action::Inspect { id } => Ok(json!(resolve(&db, &id)?)),
        Action::InspectPlugin { id, options } => {
            Ok(json!(resolve_plugin(&db, &id, options, None)?))
        }
        Action::InspectPluginAction { id, role } => {
            Ok(json!(resolve_plugin_action(&db, &id, &role)?))
        }
        Action::OpenWeb { id } => open_web(&db, &id),
        Action::PluginWebAddress { id } => Ok(json!(web_address(&db, &id)?)),
        Action::CheckPlugin { id } => {
            let lock = plugin_lock(data, &id);
            let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
            let (directory, manifest) = crate::assets::config::configured(&db, &id)?;
            let missing = crate::assets::config::missing(&directory, &manifest);
            let code = if manifest.actions.contains_key("check") {
                Some(plugin_role(&db, data, &id, "check")?)
            } else {
                None
            };
            Ok(json!({ "exitCode": code, "missing": missing }))
        }
        Action::InspectPluginPort { id } => Ok(json!(inspect_plugin_port(&db, &id)?)),
        Action::EnsurePlugin { id, options, planned_port } => {
            let lock = plugin_lock(data, &id);
            let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
            ensure_plugin(&db, data, &id, options, planned_port)
        }
        Action::RestartManagedPlugin { id } => {
            let lock = plugin_lock(data, &id);
            let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
            let (run, spec) = current_run(&db, &format!("plugin:{id}"))?.ok_or("插件已关闭")?;
            let (directory, manifest) = crate::assets::config::configured(&db, &id)?;
            let parameters = crate::assets::config::start_entry(&manifest).map_or(&[][..], |entry| entry.parameters.as_slice());
            let running_port = port_from_spec(&spec);
            let mut options = spec.launch_options;
            crate::assets::config::resolve_parameters(parameters, &mut options, &id)
                .map_err(|reason| format!("{reason}。当前服务仍在运行，关闭后可重新选择。"))?;
            if !options.allow_download && crate::tts::needs_model_download(&id, &directory, &options.model) {
                return Err("重启所需模型已缺失。当前服务仍在运行，关闭后可重新准备模型。".into());
            }
            let preferred = preferred_web_port(&id, &manifest).flatten();
            let reusable = running_port.filter(|port| plugin_ports::candidates(&id, preferred).any(|candidate| candidate == *port));
            resolve_plugin(&db, &id, options.clone(), reusable)?;
            dispatch(
                data,
                Action::Stop {
                    id: run.clone(),
                    force: false,
                },
            )?;
            wait_for_run(&db, &run, false, Duration::from_secs(8))?;
            ensure_plugin(&db, data, &id, options, reusable)
        }
        Action::Start { id, confirmed } => start(&db, data, &id, confirmed),
        Action::Save { id, profile } => {
            resolve_profile(&db, profile.clone())?;
            let raw = serde_json::to_string(&profile).map_err(error)?;
            if let Some(id) = id {
                let changed = db
                    .execute(
                        "UPDATE launch_profiles SET profile = ?1, resource_id = ?2 WHERE id = ?3",
                        params![raw, profile.resource_id, id],
                    )
                    .map_err(error)?;
                if changed == 0 {
                    return Err("启动配置不存在".into());
                }
                Ok(json!({ "id": id }))
            } else {
                let id = uuid::Uuid::new_v4().simple().to_string();
                db.execute(
                    "INSERT INTO launch_profiles VALUES (?1, ?2, ?3)",
                    params![id, profile.resource_id, raw],
                )
                .map_err(error)?;
                Ok(json!({ "id": id }))
            }
        }
        Action::Remove { id } => {
            db.execute("DELETE FROM launch_profiles WHERE id = ?1", [&id])
                .map_err(error)?;
            Ok(Value::Null)
        }
        Action::Stop { id, force } => {
            clean_stale(&db)?;
            let changed = if force {
                db.execute("UPDATE process_runs SET control = 2 WHERE id = ?1 AND state = 'stopping' AND control = 3", [&id])
            } else {
                db.execute("UPDATE process_runs SET control = 1, state = 'stopping' WHERE id = ?1 AND state IN ('starting', 'running')", [&id])
            }.map_err(error)?;
            if changed == 0 {
                return Err("实例已退出、正在停止或尚未达到强制停止条件".into());
            }
            Ok(Value::Null)
        }
        Action::Logs { id } => {
            db.query_row("SELECT id FROM process_runs WHERE id = ?1", [&id], |row| {
                row.get::<_, String>(0)
            })
            .map_err(error)?;
            let logs = data.join("logs").join("runs").join(&id);
            Ok(
                json!({ "stdout": tail(&logs.join("stdout.log"))?, "stderr": tail(&logs.join("stderr.log"))? }),
            )
        }
        Action::Scan { .. } | Action::Probe { .. } => unreachable!(),
    }
}

pub(crate) struct Handle(pub(crate) HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
        }
    }
}

pub(crate) fn identity(pid: u32) -> Option<i64> {
    let raw = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    (!raw.is_null()).then(|| created(Handle(raw).0)).flatten()
}

fn created(handle: HANDLE) -> Option<i64> {
    let mut start: FILETIME = unsafe { std::mem::zeroed() };
    let (mut exit, mut kernel, mut user) = (start, start, start);
    let ok = unsafe { GetProcessTimes(handle, &mut start, &mut exit, &mut kernel, &mut user) };
    (ok != 0 && exit.dwHighDateTime == 0 && exit.dwLowDateTime == 0)
        .then_some((i64::from(start.dwHighDateTime) << 32) | i64::from(start.dwLowDateTime))
}

fn win(status: i32) -> Result<()> {
    if status == 0 {
        Err(error(std::io::Error::last_os_error()))
    } else {
        Ok(())
    }
}

fn wide(value: impl AsRef<OsStr>) -> Vec<u16> {
    value.as_ref().encode_wide().chain(Some(0)).collect()
}

fn file_version(path: &str) -> Option<String> {
    let path = wide(path);
    let size = unsafe { GetFileVersionInfoSizeW(path.as_ptr(), std::ptr::null_mut()) };
    if !(1..=1024 * 1024).contains(&size) {
        return None;
    }
    let mut bytes = vec![0_u8; size as usize];
    if unsafe { GetFileVersionInfoW(path.as_ptr(), 0, size, bytes.as_mut_ptr().cast()) } == 0 {
        return None;
    }
    let mut value = std::ptr::null_mut();
    let mut length = 0;
    if unsafe {
        VerQueryValueW(
            bytes.as_ptr().cast(),
            wide("\\").as_ptr(),
            &mut value,
            &mut length,
        )
    } == 0
        || value.is_null()
        || length < size_of::<VS_FIXEDFILEINFO>() as u32
    {
        return None;
    }
    let version = unsafe { value.cast::<VS_FIXEDFILEINFO>().read_unaligned() };
    Some(format!(
        "{}.{}.{}.{}",
        version.dwFileVersionMS >> 16,
        version.dwFileVersionMS & 0xffff,
        version.dwFileVersionLS >> 16,
        version.dwFileVersionLS & 0xffff
    ))
}

fn quote(arg: &str) -> String {
    // 转义 Windows 命令行中引号前和结束引号前的反斜杠。
    let mut output = String::from("\"");
    let mut slashes = 0;
    for ch in arg.chars() {
        if ch == '\\' {
            slashes += 1;
            continue;
        }
        output.extend(std::iter::repeat_n(
            '\\',
            if ch == '"' { slashes * 2 + 1 } else { slashes },
        ));
        output.push(ch);
        slashes = 0;
    }
    output.extend(std::iter::repeat_n('\\', slashes * 2));
    output.push('"');
    output
}

fn job_name(id: &str) -> Vec<u16> {
    wide(format!(r"Local\ToolOrbitRun-{id}"))
}

pub(crate) fn job(id: &str) -> Result<Handle> {
    let raw = unsafe { CreateJobObjectW(std::ptr::null(), job_name(id).as_ptr()) };
    if raw.is_null() {
        return Err(error(std::io::Error::last_os_error()));
    }
    let job = Handle(raw);
    let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { std::mem::zeroed() };
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    win(unsafe {
        SetInformationJobObject(
            job.0,
            JobObjectExtendedLimitInformation,
            (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        )
    })?;
    Ok(job)
}

fn spawn_suspended(spec: &Spec, path: &Path) -> Result<(Handle, Handle, u32)> {
    let input = File::open("NUL").map_err(error)?;
    let mut output = File::create(path.join("stdout.log")).map_err(error)?;
    if let Some(port) = port_from_spec(spec) {
        if let Some(note) = &spec.web_port_note {
            writeln!(output, "[ToolOrbit] {note}").map_err(error)?;
        }
        writeln!(output, "[ToolOrbit] 启动本机端口 {port}，等待应用就绪").map_err(error)?;
    }
    let errors = File::create(path.join("stderr.log")).map_err(error)?;
    let mut startup: STARTUPINFOW = unsafe { std::mem::zeroed() };
    startup.cb = size_of::<STARTUPINFOW>() as u32;
    startup.dwFlags = STARTF_USESTDHANDLES;
    if console_executable(&spec.program).unwrap_or(true) {
        startup.dwFlags |= STARTF_USESHOWWINDOW;
        startup.wShowWindow = SW_HIDE as u16;
    }
    startup.hStdInput = input.as_raw_handle();
    startup.hStdOutput = output.as_raw_handle();
    startup.hStdError = errors.as_raw_handle();
    for handle in [startup.hStdInput, startup.hStdOutput, startup.hStdError] {
        win(unsafe { SetHandleInformation(handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) })?;
    }
    let arguments = spec.batch_line.clone().unwrap_or_else(|| {
        spec.args
            .iter()
            .map(|arg| quote(arg))
            .collect::<Vec<_>>()
            .join(" ")
    });
    let mut line = wide(format!("{} {arguments}", quote(&spec.program)));
    let mut process: PROCESS_INFORMATION = unsafe { std::mem::zeroed() };
    win(unsafe {
        CreateProcessW(
            wide(&spec.program).as_ptr(),
            line.as_mut_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            1,
            CREATE_NEW_CONSOLE | CREATE_SUSPENDED,
            std::ptr::null(),
            wide(&spec.directory).as_ptr(),
            &startup,
            &mut process,
        )
    })?;
    Ok((
        Handle(process.hProcess),
        Handle(process.hThread),
        process.dwProcessId,
    ))
}

fn console_executable(program: &str) -> std::io::Result<bool> {
    let mut file = File::open(program)?;
    file.seek(SeekFrom::Start(0x3c))?;
    let mut header = [0; 4];
    file.read_exact(&mut header)?;
    file.seek(SeekFrom::Start(
        u64::from(u32::from_le_bytes(header)) + 24 + 68,
    ))?;
    let mut subsystem = [0; 2];
    file.read_exact(&mut subsystem)?;
    Ok(u16::from_le_bytes(subsystem) != 2)
}

fn owns_listener(job: &Handle, port: u16) -> bool {
    use windows_sys::Win32::{
        NetworkManagement::IpHelper::{
            GetExtendedTcpTable, MIB_TCPROW_OWNER_PID, TCP_TABLE_OWNER_PID_LISTENER,
        },
        Networking::WinSock::AF_INET,
    };
    let mut size = 0;
    unsafe {
        GetExtendedTcpTable(
            std::ptr::null_mut(),
            &mut size,
            0,
            AF_INET as u32,
            TCP_TABLE_OWNER_PID_LISTENER,
            0,
        );
    }
    if !(4..=16 * 1024 * 1024).contains(&size) {
        return false;
    }
    let mut buffer = vec![0u32; (size as usize).div_ceil(4)];
    if unsafe {
        GetExtendedTcpTable(
            buffer.as_mut_ptr().cast(),
            &mut size,
            0,
            AF_INET as u32,
            TCP_TABLE_OWNER_PID_LISTENER,
            0,
        )
    } != 0
    {
        return false;
    }
    let base = unsafe { buffer.as_ptr().add(1).cast::<MIB_TCPROW_OWNER_PID>() };
    let count = (buffer[0] as usize)
        .min((size as usize).saturating_sub(4) / size_of::<MIB_TCPROW_OWNER_PID>());
    let rows = unsafe { std::slice::from_raw_parts(base, count) };
    rows.iter().any(|row| {
        if row.dwLocalAddr.to_ne_bytes() != [127, 0, 0, 1]
            || u16::from_be(row.dwLocalPort as u16) != port
        {
            return false;
        }
        let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, row.dwOwningPid) };
        if process.is_null() {
            return false;
        }
        let process = Handle(process);
        let mut member = 0;
        unsafe { IsProcessInJob(process.0, job.0, &mut member) != 0 && member != 0 }
    })
}

fn web_address(db: &Connection, id: &str) -> Result<String> {
    clean_stale(db)?;
    let raw: String = db.query_row(
        "SELECT spec FROM process_runs WHERE id = ?1 AND state = 'running' AND detail = '本机 Web 服务已就绪'",
        [id], |row| row.get(0)).optional().map_err(error)?.ok_or("插件 WebUI 尚未就绪")?;
    let spec: Spec = serde_json::from_str(&raw).map_err(error)?;
    let url = spec.web_url.ok_or("实例没有 WebUI")?;
    let parsed = reqwest::Url::parse(&url).map_err(error)?;
    let port = parsed.port().ok_or("无法识别插件端口")?;
    if parsed.scheme() != "http" || parsed.host_str() != Some("127.0.0.1") || port == 1421 {
        return Err("插件地址必须使用独立的本机端口".into());
    }
    // JOB_OBJECT_QUERY 允许查询本实例进程归属。
    let handle = unsafe { OpenJobObjectW(0x0004, 0, job_name(id).as_ptr()) };
    if handle.is_null() || !owns_listener(&Handle(handle), port) {
        return Err("本机端口已不属于此插件实例".into());
    }
    Ok(url)
}

pub fn plugin_web_address(data: &Path, id: &str) -> Result<String> {
    web_address(&connection(data)?, id)
}

fn open_web(db: &Connection, id: &str) -> Result<Value> {
    let url = web_address(db, id)?;
    Command::new(system_program("rundll32.exe")?)
        .args(["url.dll,FileProtocolHandler", &url])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(error)?;
    Ok(Value::Null)
}

fn active(job: &Handle) -> Result<u32> {
    let mut info: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = unsafe { std::mem::zeroed() };
    win(unsafe {
        QueryInformationJobObject(
            job.0,
            JobObjectBasicAccountingInformation,
            (&mut info as *mut JOBOBJECT_BASIC_ACCOUNTING_INFORMATION).cast(),
            size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32,
            std::ptr::null_mut(),
        )
    })?;
    Ok(info.ActiveProcesses)
}

unsafe extern "system" fn close_window(window: HWND, value: isize) -> i32 {
    let mut pid = 0;
    unsafe {
        GetWindowThreadProcessId(window, &mut pid);
    }
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if !process.is_null() {
        let process = Handle(process);
        let mut member = 0;
        if unsafe { IsProcessInJob(process.0, value as HANDLE, &mut member) } != 0 && member != 0 {
            unsafe {
                PostMessageW(window, WM_CLOSE, 0, 0);
            }
        }
    }
    1
}

unsafe extern "system" fn ignore_console(_event: u32) -> i32 {
    1
}

fn graceful(job: &Handle, pid: u32, process: &Handle) {
    unsafe {
        EnumWindows(Some(close_window), job.0 as isize);
        // 只向仍与原句柄匹配的子进程控制台广播 Ctrl+Break。
        if created(process.0).is_some() && AttachConsole(pid) != 0 {
            SetConsoleCtrlHandler(Some(ignore_console), 1);
            GenerateConsoleCtrlEvent(CTRL_BREAK_EVENT, 0);
            thread::sleep(Duration::from_millis(150));
            FreeConsole();
        }
    }
}

fn supervise_run(db: &Connection, data: &Path, id: &str) -> Result<()> {
    let raw: String = db
        .query_row(
            "SELECT spec FROM process_runs WHERE id = ?1 AND supervisor IS NULL
        AND state IN ('starting', 'stopping')",
            [id],
            |row| row.get(0),
        )
        .map_err(error)?;
    let spec: Spec = serde_json::from_str(&raw).map_err(error)?;
    let supervisor = std::process::id();
    let timestamp = identity(supervisor).ok_or("无法获取运行进程身份")?;
    let claimed = db
        .execute(
            "UPDATE process_runs SET supervisor = ?1, supervisor_created = ?2
        WHERE id = ?3 AND supervisor IS NULL AND state IN ('starting', 'stopping')",
            params![supervisor, timestamp, id],
        )
        .map_err(error)?;
    if claimed == 0 {
        return Ok(());
    }
    if let Some(key) = &spec.plugin_data {
        let folder = data.join("plugin-data").join(key);
        fs::create_dir_all(&folder).map_err(error)?;
        // 此进程只监督一个运行实例，环境变量只传给这个插件。
        std::env::set_var("TOOLORBIT_PLUGIN_DATA_DIR", &folder);
        std::env::set_var("TOOLORBIT_MANAGED_PLUGIN", "1");
        // 兼容仍使用旧环境变量的独立插件。
        std::env::set_var("BAIGONG_PLUGIN_DATA_DIR", &folder);
        if key == "index-tts" {
            let local_uv = Path::new(&spec.directory).join(".runtime/uv-env/Scripts");
            if local_uv.join("uv.exe").is_file() {
                let inherited = std::env::var_os("PATH").unwrap_or_default();
                let paths = std::iter::once(local_uv).chain(std::env::split_paths(&inherited));
                std::env::set_var("PATH", std::env::join_paths(paths).map_err(error)?);
            }
        }
        if key == "qwen3-tts" {
            let cache = folder.join("cache");
            std::env::set_var("TMP", &cache);
            std::env::set_var("TEMP", &cache);
            std::env::set_var("TORCHINDUCTOR_CACHE_DIR", &cache);
            std::env::set_var(
                "PYTHONPATH",
                Path::new(&spec.directory).join(".runtime/Qwen3-TTS"),
            );
            std::env::set_var(
                "HF_HUB_CACHE",
                Path::new(&spec.directory).join(".runtime/model-cache"),
            );
        }
        if crate::tts::by_id(key).is_some() && !spec.launch_options.allow_download {
            std::env::set_var("HF_HUB_OFFLINE", "1");
            std::env::set_var("TRANSFORMERS_OFFLINE", "1");
            std::env::set_var("UV_OFFLINE", "1");
        }
    }
    let logs = data.join("logs").join("runs").join(id);
    fs::create_dir_all(&logs).map_err(error)?;
    let job = job(id)?;
    let (child, thread_handle, pid) = spawn_suspended(&spec, &logs)?;
    if let Err(failure) = win(unsafe { AssignProcessToJobObject(job.0, child.0) }) {
        unsafe {
            TerminateProcess(child.0, 1);
        }
        return Err(failure);
    }
    let timestamp = created(child.0).ok_or("无法获取应用进程身份")?;
    db.execute(
        "UPDATE process_runs SET pid = ?1, created = ?2,
        state = CASE WHEN control = 1 THEN 'stopping' ELSE 'running' END WHERE id = ?3",
        params![pid, timestamp, id],
    )
    .map_err(error)?;
    if unsafe { ResumeThread(thread_handle.0) } == u32::MAX {
        return Err(error(std::io::Error::last_os_error()));
    }
    drop(thread_handle);
    db.execute("UPDATE entries SET last_opened = unixepoch()
        WHERE id = (SELECT target FROM process_runs WHERE id = ?1)
        OR id = (SELECT resource_id FROM launch_profiles WHERE id = (SELECT target FROM process_runs WHERE id = ?1))",
        [id]).map_err(error)?;
    let mut requested = None;
    let started = Instant::now();
    let http = if spec.ready_url.is_empty() {
        None
    } else {
        Some(
            reqwest::blocking::Client::builder()
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_millis(400))
                .build()
                .map_err(error)?,
        )
    };
    let mut ready = spec.ready_url.is_empty();
    let web_port = spec
        .web_url
        .as_ref()
        .and_then(|url| reqwest::Url::parse(url).ok())
        .and_then(|url| url.port());
    let mut next_probe = Instant::now();
    let mut timeout_written = false;
    while active(&job)? > 0 {
        let control: u32 = db
            .query_row(
                "SELECT control FROM process_runs WHERE id = ?1",
                [id],
                |row| row.get(0),
            )
            .map_err(error)?;
        if control == 2 {
            win(unsafe { TerminateJobObject(job.0, 1) })?;
        } else if control == 1 && requested.is_none() {
            graceful(&job, pid, &child);
            requested = Some(Instant::now());
        } else if control == 1
            && requested.is_some_and(|time| time.elapsed() >= Duration::from_secs(5))
        {
            db.execute("UPDATE process_runs SET control = 3, detail = '等待退出超时，可确认后强制结束' WHERE id = ?1 AND control = 1", [id]).map_err(error)?;
        }
        if control == 0 && Instant::now() >= next_probe && (!ready || web_port.is_some()) {
            next_probe =
                Instant::now() + Duration::from_secs(if timeout_written || ready { 3 } else { 1 });
            if let Some(client) = &http {
                if web_port.is_none_or(|port| owns_listener(&job, port))
                    && client
                        .get(&spec.ready_url)
                        .send()
                        .is_ok_and(|response| response.status().is_success())
                {
                    if !ready {
                        db.execute(
                            "UPDATE process_runs SET detail = '本机 Web 服务已就绪' WHERE id = ?1",
                            [id],
                        )
                        .map_err(error)?;
                    }
                    ready = true;
                } else if ready {
                    ready = false;
                    db.execute(
                        "UPDATE process_runs SET detail = '本机 Web 服务暂不可访问' WHERE id = ?1",
                        [id],
                    )
                    .map_err(error)?;
                } else if !timeout_written
                    && started.elapsed()
                        >= Duration::from_secs(if web_port.is_some() { 180 } else { 30 })
                {
                    db.execute("UPDATE process_runs SET detail = '仍在等待 WebUI，请查看运行日志' WHERE id = ?1", [id]).map_err(error)?;
                    timeout_written = true;
                    if web_port.is_none() {
                        ready = true;
                    }
                }
            }
        }
        thread::sleep(Duration::from_millis(250));
    }
    let mut exit_code = 0;
    win(unsafe { GetExitCodeProcess(child.0, &mut exit_code) })?;
    db.execute("UPDATE process_runs SET state = 'exited', exit_code = ?1,
        detail = CASE WHEN control <> 0 THEN '已按请求停止' ELSE NULL END, control = 0 WHERE id = ?2",
        params![exit_code, id]).map_err(error)?;
    Ok(())
}

pub fn supervise(data: &Path, id: &str) -> Result<()> {
    if uuid::Uuid::parse_str(id).is_err() {
        return Err("运行实例 ID 无效".into());
    }
    let db = connection(data)?;
    if let Err(message) = supervise_run(&db, data, id) {
        db.execute("UPDATE process_runs SET state = 'failed', detail = ?1 WHERE id = ?2 AND supervisor = ?3",
            params![message, id, std::process::id()]).map_err(error)?;
        return Err(message);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn plugin_target_resolves_direct_and_action_targets() {
        let data = tempfile::tempdir().unwrap();
        assert_eq!(super::plugin_for_target(data.path(), "plugin:example").unwrap().as_deref(), Some("example"));
        assert_eq!(super::plugin_for_target(data.path(), "plugin-action:menu:example").unwrap().as_deref(), Some("example"));
        assert_eq!(super::plugin_for_target(data.path(), "ordinary-resource").unwrap(), None);
    }

    #[test]
    fn guarded_runtime_rejects_locked_plugin_actions() {
        let data = tempfile::tempdir().unwrap();
        let db = crate::catalog::connect(data.path()).unwrap();
        db.execute_batch("CREATE TABLE private_plugins (id TEXT PRIMARY KEY); INSERT INTO private_plugins VALUES ('example');").unwrap();
        let error = super::dispatch_guarded(data.path(), super::Action::CheckPlugin { id: "example".into() }, None).unwrap_err();
        assert!(error.contains("隐私空间已锁定"));
        let error = super::dispatch_guarded(data.path(), super::Action::Inspect { id: "plugin:example".into() }, None).unwrap_err();
        assert!(error.contains("隐私空间已锁定"));
    }
    use super::*;

    #[test]
    fn starting_plugin_holds_main_and_auxiliary_ports_until_exit() {
        let directory = tempfile::tempdir().unwrap();
        let db = connection(directory.path()).unwrap();
        db.execute(
            "INSERT INTO process_runs (id, target, spec, started, state)
             VALUES ('first', 'plugin:gpt-sovits', ?1, ?2, 'starting')",
            params![json!({"webUrl": "http://127.0.0.1:9874/"}).to_string(), now()],
        )
        .unwrap();
        assert_eq!(active_plugin_ports(&db).unwrap(), (9871..=9874).collect());
        db.execute("UPDATE process_runs SET state = 'exited'", []).unwrap();
        assert!(active_plugin_ports(&db).unwrap().is_empty());
    }

    #[test]
    fn scanned_web_parameters_are_passed_to_the_windows_script() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        fs::write(root.join("start.ps1"), r#"param($HostAddress, $Port, $Model, $Precision)
Write-Output "$HostAddress|${Port}|$Model|$Precision"
"#).unwrap();
        let manifest = json!({
            "schemaVersion": 2, "id": "launch-parameters-test", "name": "启动参数测试", "version": "1",
            "actions": {"start": {
                "kind": "powershell", "path": "start.ps1",
                "args": ["-HostAddress", "{host}", "-Port", "{port}"],
                "parameters": [
                    {"id": "model", "label": "模型", "flag": "-Model",
                        "choices": [{"value":"base", "label":"基础"}, {"value":"large model", "label":"大型"}],
                        "default": "base"},
                    {"id": "precision", "label":"精度", "flag":"-Precision",
                        "choices":[{"value":"fp16", "label":"半精度"}], "default":"fp16"}
                ]
            }},
            "web": {"openPath": "/", "healthPath": "/"}
        });
        fs::write(root.join("manifest.json"), manifest.to_string()).unwrap();
        let db = connection(root).unwrap();
        let id = "launch-parameters-test";
        let _ = crate::assets::find_plugin(&db, id);
        db.execute("INSERT INTO plugin_paths VALUES (?1, ?2)", params![id, root.to_string_lossy()]).unwrap();

        let prompt = ensure_plugin(&db, root, id, Default::default(), None).unwrap();
        assert_eq!(prompt["parameters"][0]["id"], "model");
        let stale = crate::tts::Options { parameter_schema: Some(vec![]), ..Default::default() };
        assert_eq!(ensure_plugin(&db, root, id, stale, None).unwrap(), prompt);

        let mut selected = crate::tts::Options::default();
        selected.parameters.insert("model".into(), "large model".into());
        let initial = resolve_plugin(&db, id, selected.clone(), None).unwrap();
        let occupied = reqwest::Url::parse(initial.web_url.as_deref().unwrap())
            .unwrap()
            .port()
            .unwrap();
        assert!(plugin_ports::FALLBACK_PORTS.contains(&occupied));
        let listener = std::net::TcpListener::bind(("127.0.0.1", occupied)).unwrap();
        let spec = resolve_confirmed(&db, &format!("plugin:{id}"), initial).unwrap();
        let address = spec.web_url.as_ref().unwrap();
        let port = reqwest::Url::parse(address).unwrap().port().unwrap();
        assert_ne!(port, occupied);
        drop(listener);
        let output = Command::new(&spec.program)
            .args(["-ExecutionPolicy", "Bypass"])
            .args(&spec.args)
            .current_dir(root)
            .output().unwrap();
        assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
        assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), format!("127.0.0.1|{port}|large model|fp16"));
        assert_eq!(spec.launch_options.parameters["model"], "large model");
    }

    #[test]
    fn windows_arguments_preserve_quotes_and_final_backslashes() {
        assert_eq!(quote(""), "\"\"");
        assert_eq!(quote("目录\\"), "\"目录\\\\\"");
        assert_eq!(quote("one\\\"two"), "\"one\\\\\\\"two\"");
    }
}
