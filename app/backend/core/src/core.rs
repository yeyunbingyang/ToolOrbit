use crate::plugin_ports;
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, OpenOptions},
    io::{self, Read, Seek, SeekFrom, Write},
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Mutex, MutexGuard},
    thread::sleep,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, FILETIME, HANDLE},
    System::Threading::{
        GetProcessTimes, OpenProcess, TerminateProcess, PROCESS_QUERY_LIMITED_INFORMATION,
        PROCESS_TERMINATE,
    },
};

pub type Result<T> = std::result::Result<T, String>;

const PLUGIN: &str = "baidu-pan-transfers";
pub(crate) const PLUGIN_DIRECTORY: &str = "drive-BaiduPanFilesTransfers";
const ENTRY: &str = "BaiduPanFilesTransfers.py";
const LEGACY_PORT: u16 = 8765;
const CREATE_NO_WINDOW: u32 = 0x08000000;
const INSTALL_LOG: &str = "python-install.log";
const SERVICE_LOG: &str = "baidu-pan.log";
const LOG_TAIL_BYTES: u64 = 24 * 1024;
pub const BACKGROUNDS: [&str; 10] = [
    "gradient-ascii",
    "dark-veil",
    "aurora",
    "silk",
    "pattern-waves",
    "threads",
    "grainient",
    "dot-field",
    "topography",
    "crt-warp",
];

#[derive(Serialize, Deserialize)]
struct Settings {
    trusted_path: Option<PathBuf>,
    background: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            trusted_path: None,
            background: BACKGROUNDS[0].into(),
        }
    }
}

#[derive(Clone, Deserialize, PartialEq, Eq)]
struct Instance {
    plugin_id: String,
    protocol: u32,
    instance_id: String,
    owner: String,
    pid: u32,
    port: u16,
    project: PathBuf,
}

#[derive(Deserialize)]
struct Health {
    #[serde(flatten)]
    instance: Instance,
    task_status: Option<String>,
    stopping: bool,
}

impl Health {
    fn active(&self) -> bool {
        matches!(self.task_status.as_deref(), Some("running" | "paused"))
    }
}

#[derive(Serialize, Deserialize)]
struct Owner {
    id: String,
    token: String,
    identity: Option<Identity>,
}

#[derive(Serialize, Deserialize, Clone)]
struct Identity {
    instance_id: String,
    pid: u32,
    created: u64,
}

impl Identity {
    fn matches(&self, instance: &Instance) -> bool {
        self.pid == instance.pid && self.instance_id == instance.instance_id
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    project: String,
    state: &'static str,
    port: Option<u16>,
    instance_id: Option<String>,
    task: Option<String>,
    managed: bool,
    operation: Option<&'static str>,
    force_available: bool,
}

#[derive(Serialize)]
pub struct PluginLogs {
    install: String,
    service: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preflight {
    pub trusted: bool,
    pub needs_setup: bool,
    pub existing: bool,
    pub planned_port: u16,
    pub command: String,
    pub project: String,
}

#[derive(Serialize)]
pub struct GitStatus {
    root: String,
    branch: String,
    commit: String,
    changes: usize,
}

pub struct Core {
    data: PathBuf,
    project: PathBuf,
    instance_file: PathBuf,
    http: reqwest::blocking::Client,
    settings: Mutex<()>,
    operation: Mutex<Option<&'static str>>,
    force: Mutex<Option<Identity>>,
}

fn diagnostic(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|error| error.into_inner())
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Result<Option<T>> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map(Some).map_err(diagnostic),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(diagnostic(error)),
    }
}

fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<()> {
    let folder = path.parent().expect("数据文件必须包含目录");
    fs::create_dir_all(folder).map_err(diagnostic)?;
    let mut temp = tempfile::NamedTempFile::new_in(folder).map_err(diagnostic)?;
    serde_json::to_writer(&mut temp, value).map_err(diagnostic)?;
    temp.flush().map_err(diagnostic)?;
    temp.persist(path).map_err(diagnostic)?;
    Ok(())
}

fn verify_project(path: &Path) -> Result<PathBuf> {
    let project =
        dunce::canonicalize(path).map_err(|_| "ToolOrbit内的插件目录不可访问".to_string())?;
    if !project.join(ENTRY).is_file()
        || !project.join("requirements.txt").is_file()
        || !project.join("src").join("workbench_runtime.py").is_file()
    {
        return Err("ToolOrbit plugins 目录中的百度网盘插件源码不完整".into());
    }
    Ok(project)
}

fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut command = Command::new(program);
    command
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null());
    command
}

fn python_for(project: &Path) -> PathBuf {
    project
        .join("venv-workbench")
        .join("Scripts")
        .join("python.exe")
}

fn python_ready(python: &Path, project: &Path) -> bool {
    python.is_file() && command(python)
        .current_dir(project)
        .args(["-c", "import sys; assert sys.version_info >= (3, 10); import requests, retrying, ttkbootstrap, flask, playwright, keyring"])
        .output()
        .is_ok_and(|result| result.status.success())
}

fn python_launcher() -> Result<(&'static str, &'static [&'static str])> {
    for (program, args) in [("py.exe", &["-3"][..]), ("python.exe", &[][..])] {
        if command(program)
            .args(args)
            .args(["-c", "import sys; assert sys.version_info >= (3, 10)"])
            .output()
            .is_ok_and(|result| result.status.success())
        {
            return Ok((program, args));
        }
    }
    Err("找不到 Python 3.10 或更新版本，请先安装 Python。".into())
}

fn loopback(port: u16) -> String {
    format!("http://127.0.0.1:{port}")
}

struct Process(HANDLE);

impl Process {
    fn open(pid: u32, terminate: bool) -> Option<Self> {
        let mut access = PROCESS_QUERY_LIMITED_INFORMATION;
        if terminate {
            access |= PROCESS_TERMINATE;
        }
        // 句柄绑定到具体进程，即使之后 PID 被系统重用也不会指向新进程。
        let handle = unsafe { OpenProcess(access, 0, pid) };
        (!handle.is_null()).then_some(Self(handle))
    }

    fn created(&self) -> Option<u64> {
        let mut creation: FILETIME = unsafe { std::mem::zeroed() };
        let mut exit = creation;
        let mut kernel = creation;
        let mut user = creation;
        let ok =
            unsafe { GetProcessTimes(self.0, &mut creation, &mut exit, &mut kernel, &mut user) };
        (ok != 0 && exit.dwHighDateTime == 0 && exit.dwLowDateTime == 0).then_some(
            (u64::from(creation.dwHighDateTime) << 32) | u64::from(creation.dwLowDateTime),
        )
    }

    fn terminate(&self) -> Result<()> {
        if unsafe { TerminateProcess(self.0, 1) } == 0 {
            return Err(diagnostic(io::Error::last_os_error()));
        }
        Ok(())
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        unsafe { CloseHandle(self.0) };
    }
}

impl Core {
    pub fn data_path(&self) -> &Path {
        &self.data
    }

    pub fn new(data: PathBuf) -> Result<Self> {
        let project = crate::tts::project_directory(PLUGIN_DIRECTORY)?;
        let local = std::env::var_os("LOCALAPPDATA").ok_or("找不到 Windows 本机应用数据目录")?;
        let http = reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(2))
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(diagnostic)?;
        Ok(Self {
            data,
            project,
            instance_file: PathBuf::from(local)
                .join("BaiduPanFilesTransfers")
                .join("instance-v1.json"),
            http,
            settings: Mutex::new(()),
            operation: Mutex::new(None),
            force: Mutex::new(None),
        })
    }

    fn settings_path(&self) -> PathBuf {
        self.data.join("settings.json")
    }
    fn owner_path(&self) -> PathBuf {
        self.data.join("managed-instance.json")
    }
    fn logs_path(&self) -> PathBuf {
        self.data.join("logs")
    }

    fn settings(&self) -> Result<Settings> {
        Ok(read_json(&self.settings_path())?.unwrap_or_default())
    }

    pub fn webview_profile(&self) -> PathBuf {
        self.project
            .ancestors()
            .skip(1)
            .find(|root| root.join("modules/apps").is_dir() || root.join("plugins").is_dir())
            .map(|root| root.join(".runtime").join("webview"))
            .unwrap_or_else(|| self.data.join("webview-desktop"))
    }

    pub fn background(&self) -> Result<String> {
        let background = self.settings()?.background;
        Ok(if BACKGROUNDS.contains(&background.as_str()) {
            background
        } else {
            BACKGROUNDS[0].into()
        })
    }

    pub fn set_background(&self, background: String) -> Result<()> {
        if !BACKGROUNDS.contains(&background.as_str()) {
            return Err("未知背景".into());
        }
        let _guard = lock(&self.settings);
        let mut settings = self.settings()?;
        settings.background = background;
        write_json(&self.settings_path(), &settings)
    }

    fn instance(&self) -> Result<Option<Health>> {
        let Some(instance): Option<Instance> = read_json(&self.instance_file)? else {
            return Ok(None);
        };
        if instance.plugin_id != PLUGIN
            || instance.protocol != 1
            || instance.port == 0
            || instance.instance_id.len() != 32
            || !instance
                .instance_id
                .bytes()
                .all(|digit| digit.is_ascii_hexdigit())
        {
            return Err("插件运行记录使用了不兼容的协议".into());
        }
        let health = self
            .http
            .get(format!("{}/api/health", loopback(instance.port)))
            .send()
            .and_then(|response| response.error_for_status()?.json::<Health>());
        Ok(health.ok().filter(|health| health.instance == instance))
    }

    fn selected_instance(&self) -> Result<Option<Health>> {
        let instance = self.instance()?;
        if let Some(health) = &instance {
            let project = verify_project(&self.project)?;
            if dunce::canonicalize(&health.instance.project).ok().as_ref() != Some(&project) {
                return Err("其他目录的百度网盘工作台正在运行。请从原入口退出后重试。".into());
            }
        }
        Ok(instance)
    }

    fn owner(&self, instance: &Instance) -> Result<Option<Owner>> {
        let record: Option<Owner> = read_json(&self.owner_path())?;
        Ok(record.filter(|owner| {
            !instance.owner.is_empty()
                && owner.id == instance.owner
                && owner.identity.as_ref().is_none_or(|identity| {
                    identity.matches(instance)
                        && Process::open(identity.pid, false).and_then(|process| process.created())
                            == Some(identity.created)
                })
        }))
    }

    fn ensure_identity(&self, mut owner: Owner, instance: &Instance) -> Result<Owner> {
        if owner.identity.is_none() {
            let created = Process::open(instance.pid, false)
                .and_then(|process| process.created())
                .ok_or("无法确认插件进程身份")?;
            owner.identity = Some(Identity {
                instance_id: instance.instance_id.clone(),
                pid: instance.pid,
                created,
            });
            write_json(&self.owner_path(), &owner)?;
        }
        Ok(owner)
    }

    fn log(&self, file: &str) -> Result<fs::File> {
        let folder = self.logs_path();
        fs::create_dir_all(&folder).map_err(diagnostic)?;
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(folder.join(file))
            .map_err(diagnostic)
    }

    fn log_tail(&self, name: &str) -> Result<String> {
        let mut file = match fs::File::open(self.logs_path().join(name)) {
            Ok(file) => file,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(String::new()),
            Err(error) => return Err(diagnostic(error)),
        };
        let offset = file
            .metadata()
            .map_err(diagnostic)?
            .len()
            .saturating_sub(LOG_TAIL_BYTES);
        file.seek(SeekFrom::Start(offset)).map_err(diagnostic)?;
        let mut bytes = Vec::new();
        file.take(LOG_TAIL_BYTES)
            .read_to_end(&mut bytes)
            .map_err(diagnostic)?;
        let mut start = 0;
        if offset > 0 {
            // 从完整行开始显示，避免切断 UTF-8 字符或误读半行。
            start = bytes
                .iter()
                .position(|byte| *byte == b'\n')
                .map_or(0, |index| index + 1);
        }
        Ok(String::from_utf8_lossy(&bytes[start..]).into_owned())
    }

    pub fn plugin_logs(&self) -> Result<PluginLogs> {
        Ok(PluginLogs {
            install: self.log_tail(INSTALL_LOG)?,
            service: self.log_tail(SERVICE_LOG)?,
        })
    }

    pub fn logs(&self) -> Result<PathBuf> {
        let path = self.logs_path();
        fs::create_dir_all(&path).map_err(diagnostic)?;
        Ok(path)
    }

    pub fn status(&self) -> Result<Status> {
        let health = self.instance()?;
        let project = verify_project(&self.project).ok();
        let available = lock(&self.force).as_ref().is_some_and(|identity| {
            Process::open(identity.pid, false).and_then(|process| process.created())
                == Some(identity.created)
                && health.as_ref().is_none_or(|health| !health.active())
        });
        let mut status = Status {
            state: if project.is_some() {
                "offline"
            } else {
                "missing"
            },
            project: self.project.to_string_lossy().into_owned(),
            port: None,
            instance_id: None,
            task: None,
            managed: false,
            operation: *lock(&self.operation),
            force_available: available,
        };
        if let Some(health) = health {
            if let Some(project) = project {
                if dunce::canonicalize(&health.instance.project).ok().as_ref() != Some(&project) {
                    status.state = "blocked";
                    status.force_available = false;
                    return Ok(status);
                }
            } else {
                return Ok(status);
            }
            status.managed = self.owner(&health.instance)?.is_some();
            status.state = if health.stopping {
                "stopping"
            } else if status.managed {
                "online"
            } else {
                "external"
            };
            status.port = Some(health.instance.port);
            status.instance_id = Some(health.instance.instance_id);
            status.task = health.task_status;
        } else if available {
            status.state = "unreachable";
        }
        Ok(status)
    }

    pub fn open(&self) -> Result<(u16, String)> {
        self.selected_instance()?
            .map(|health| (health.instance.port, health.instance.instance_id))
            .ok_or_else(|| "插件尚未就绪".into())
    }

    pub fn open_browser(&self) -> Result<()> {
        let (port, _) = self.open()?;
        // 在无控制台的辅助进程中调用 Windows 默认浏览器。地址仅由已验证的端口生成。
        let status = command("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command"])
            .arg("Start-Process -FilePath $env:TOOLORBIT_PLUGIN_URL -ErrorAction Stop")
            .env("TOOLORBIT_PLUGIN_URL", format!("{}/", loopback(port)))
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(diagnostic)?;
        if !status.success() {
            return Err(format!("无法在默认浏览器中打开 WebUI（{status}）"));
        }
        Ok(())
    }

    pub fn inspect(&self) -> Result<Preflight> {
        let settings = self.settings()?;
        let project = verify_project(&self.project)?;
        let running_port = self.selected_instance()?.map(|health| health.instance.port);
        let existing = running_port.is_some();
        let planned_port = match running_port {
            Some(port) => port,
            None => self.select_port(None, None)?,
        };
        let python = python_for(&project);
        let needs_setup = !existing && !python_ready(&python, &project);
        if needs_setup && !python.is_file() {
            python_launcher()?;
        }
        Ok(Preflight {
            trusted: settings.trusted_path.as_ref() == Some(&project),
            existing,
            planned_port,
            needs_setup,
            command: format!(
                "{} {} --web --no-browser --port {planned_port}",
                python.display(),
                ENTRY
            ),
            project: project.to_string_lossy().into_owned(),
        })
    }

    fn with_operation<T>(
        &self,
        name: &'static str,
        operation: impl FnOnce() -> Result<T>,
    ) -> Result<T> {
        {
            let mut active = lock(&self.operation);
            if active.is_some() {
                return Err("插件正在处理上一项操作".into());
            }
            *active = Some(name);
        }
        struct Reset<'a>(&'a Mutex<Option<&'static str>>);
        impl Drop for Reset<'_> {
            fn drop(&mut self) {
                *lock(self.0) = None;
            }
        }
        let _reset = Reset(&self.operation);
        operation()
    }

    fn setup(&self, project: &Path, python: &Path) -> Result<()> {
        let mut log = self.log(INSTALL_LOG)?;
        writeln!(log, "\n[ToolOrbit] 准备插件 Python 环境").map_err(diagnostic)?;
        if !python.is_file() {
            writeln!(log, "[ToolOrbit] 正在创建专属虚拟环境").map_err(diagnostic)?;
            let (launcher, args) = python_launcher()?;
            let status = command(launcher)
                .args(args)
                .args(["-m", "venv", "venv-workbench"])
                .current_dir(project)
                .stdout(log.try_clone().map_err(diagnostic)?)
                .stderr(log.try_clone().map_err(diagnostic)?)
                .status()
                .map_err(diagnostic)?;
            if !status.success() {
                return Err("创建插件虚拟环境失败，请查看安装日志。".into());
            }
        }
        writeln!(log, "[ToolOrbit] 正在安装项目依赖").map_err(diagnostic)?;
        let status = command(python)
            .args([
                "-m",
                "pip",
                "--disable-pip-version-check",
                "install",
                "-r",
                "requirements.txt",
            ])
            .current_dir(project)
            .stdout(log.try_clone().map_err(diagnostic)?)
            .stderr(log.try_clone().map_err(diagnostic)?)
            .status()
            .map_err(diagnostic)?;
        if !status.success() || !python_ready(python, project) {
            writeln!(log, "[ToolOrbit] 依赖安装失败").map_err(diagnostic)?;
            return Err("插件依赖安装失败，请查看安装日志。".into());
        }
        writeln!(log, "[ToolOrbit] 依赖已就绪").map_err(diagnostic)?;
        Ok(())
    }

    pub fn prepare(&self, approved_project: &str) -> Result<()> {
        self.with_operation("preparing", || {
            let project = verify_project(&self.project)?;
            if project != Path::new(approved_project) {
                return Err("插件目录已变化，请重新确认".into());
            }
            if self.selected_instance()?.is_some() || self.legacy_running() {
                return Err("请先停止百度网盘插件再准备环境".into());
            }
            let python = python_for(&project);
            if python_ready(&python, &project) { return Ok(()); }
            self.setup(&project, &python)
        })
    }

    fn legacy_running(&self) -> bool {
        // 老版本尚无健康接口。识别旧页面后请用户关闭旧进程，避免并行写入。
        self.http
            .get(loopback(LEGACY_PORT))
            .send()
            .ok()
            .filter(|response| response.status().is_success())
            .and_then(|mut response| {
                use std::io::Read;
                let mut body = String::new();
                (&mut response).take(4096).read_to_string(&mut body).ok()?;
                Some(body)
            })
            .is_some_and(|body| {
                body.contains("批量转存工作台 · BaiduPanFilesTransfers")
                    && body.contains("name=\"csrf-token\"")
            })
    }

    pub fn start(&self, approved: bool, install: bool, approved_project: &str) -> Result<u16> {
        self.start_with_port(approved, install, approved_project, None)
    }

    pub fn start_with_port(&self, approved: bool, install: bool, approved_project: &str, planned: Option<u16>) -> Result<u16> {
        static START: Mutex<()> = Mutex::new(());
        let _start = lock(&START);
        self.with_operation("starting", || {
            writeln!(self.log(SERVICE_LOG)?, "\n[ToolOrbit] 检查插件环境").map_err(diagnostic)?;
            let project = verify_project(&self.project)?;
            if Path::new(approved_project) != project {
                return Err("插件目录已变化，请重新检查启动命令。".into());
            }
            if let Some(health) = self.selected_instance()? {
                return Ok(health.instance.port);
            }
            if self.legacy_running() {
                return Err("检测到旧版百度网盘工作台。请退出旧进程后重试。".into());
            }
            {
                let _guard = lock(&self.settings);
                let mut settings = self.settings()?;
                if settings.trusted_path.as_ref() != Some(&project) {
                    if !approved {
                        return Err("请先确认插件的启动命令。".into());
                    }
                    settings.trusted_path = Some(project.clone());
                    write_json(&self.settings_path(), &settings)?;
                }
            }
            let python = python_for(&project);
            if !python_ready(&python, &project) {
                if !install {
                    return Err("缺少插件依赖，请先确认安装。".into());
                }
                self.setup(&project, &python)?;
            }
            self.launch(&project, &python, planned)
        })
    }

    fn select_port(&self, planned: Option<u16>, rejected: Option<u16>) -> Result<u16> {
        let id = crate::assets::BUILTIN_ID;
        let candidates = || plugin_ports::candidates(id, Some(plugin_ports::BAIDU_PORT));
        let active = crate::runner::reserved_plugin_ports(&self.data)?;
        let dynamic = plugin_ports::dynamic_tcp_ports();
        planned.filter(|port| candidates().any(|candidate| candidate == *port))
            .into_iter().chain(candidates())
            .find(|port| Some(*port) != rejected && plugin_ports::available(id, *port, dynamic.as_ref(), &active))
            .ok_or_else(|| "百度网盘首选端口及 28780–28799 备用端口均不可用".into())
    }

    fn launch(&self, project: &Path, python: &Path, planned: Option<u16>) -> Result<u16> {
        let _guard = plugin_ports::START.lock().unwrap_or_else(|failure| failure.into_inner());
        if let Some(health) = self.selected_instance()? {
            return Ok(health.instance.port);
        }
        let first = self.select_port(planned, None)?;
        if first != planned.unwrap_or(plugin_ports::BAIDU_PORT) {
            writeln!(self.log(SERVICE_LOG)?, "[ToolOrbit] 预选端口不可用，切换到 {first}").map_err(diagnostic)?;
        }
        let (port, conflict) = self.spawn(project, python, first)?;
        if let Some(port) = port {
            return Ok(port);
        }
        if conflict && !self.legacy_running() {
            let next = self.select_port(None, Some(first))?;
            writeln!(self.log(SERVICE_LOG)?, "[ToolOrbit] 端口 {first} 绑定冲突，改用 {next}").map_err(diagnostic)?;
            if let (Some(port), _) = self.spawn(project, python, next)? {
                return Ok(port);
            }
        }
        Err("插件退出，请查看运行日志。".into())
    }

    fn spawn(&self, project: &Path, python: &Path, port: u16) -> Result<(Option<u16>, bool)> {
        let owner = Owner {
            id: uuid::Uuid::new_v4().simple().to_string(),
            token: format!(
                "{}{}",
                uuid::Uuid::new_v4().simple(),
                uuid::Uuid::new_v4().simple()
            ),
            identity: None,
        };
        // 先记录令牌，ToolOrbit异常退出后仍可以识别自己启动的服务。
        write_json(&self.owner_path(), &owner)?;
        *lock(&self.force) = None;
        let mut log = self.log(SERVICE_LOG)?;
        writeln!(log, "[ToolOrbit] 启动插件，本机端口 {port}").map_err(diagnostic)?;
        let mut child = command(python)
            .args([
                "-u",
                ENTRY,
                "--web",
                "--no-browser",
                "--port",
                &port.to_string(),
            ])
            .current_dir(project)
            .env("PYTHONIOENCODING", "utf-8")
            .env("BAIDUPAN_WORKBENCH_OWNER", &owner.id)
            .env("BAIDUPAN_WORKBENCH_TOKEN", &owner.token)
            .stdout(log.try_clone().map_err(diagnostic)?)
            .stderr(log.try_clone().map_err(diagnostic)?)
            .spawn()
            .map_err(|error| {
                let _ = writeln!(log, "[ToolOrbit] 无法启动 Python：{error}");
                format!("无法启动 Python：{error}")
            })?;
        let deadline = Instant::now() + Duration::from_secs(20);
        while Instant::now() < deadline {
            if let Some(health) = self.selected_instance()? {
                if health.instance.owner == owner.id {
                    self.ensure_identity(owner, &health.instance)?;
                }
                writeln!(
                    log,
                    "[ToolOrbit] 插件已就绪，本机端口 {}",
                    health.instance.port
                )
                .map_err(diagnostic)?;
                return Ok((Some(health.instance.port), false));
            }
            if let Some(status) = child.try_wait().map_err(diagnostic)? {
                writeln!(log, "[ToolOrbit] 插件进程已退出（{status}）").map_err(diagnostic)?;
                return Ok((None, status.code() == Some(plugin_ports::BIND_CONFLICT_EXIT as i32)
                    || plugin_ports::bind_conflict(port)));
            }
            sleep(Duration::from_millis(200));
        }
        writeln!(log, "[ToolOrbit] 等待插件就绪超时").map_err(diagnostic)?;
        Err("插件启动等待超时，请稍后刷新状态或查看运行日志。".into())
    }

    fn shutdown(&self) -> Result<()> {
        let health = self.selected_instance()?.ok_or("插件当前不可访问")?;
        let owner = self
            .owner(&health.instance)?
            .ok_or("外部启动的插件须从原入口退出。")?;
        let owner = self.ensure_identity(owner, &health.instance)?;
        let identity = owner.identity.expect("已核实进程身份");
        let active = health.active();
        let response = self
            .http
            .post(format!(
                "{}/api/workbench/shutdown",
                loopback(health.instance.port)
            ))
            .bearer_auth(&owner.token)
            .send()
            .and_then(|response| response.error_for_status());
        if response.is_err() {
            if !active {
                *lock(&self.force) = Some(identity);
            }
            return Err("无法发送关闭请求，请查看插件状态。".into());
        }
        self.wait_for_exit(identity)
    }

    fn wait_for_exit(&self, identity: Identity) -> Result<()> {
        let mut deadline = Instant::now() + Duration::from_secs(8);
        loop {
            if Process::open(identity.pid, false).and_then(|process| process.created())
                != Some(identity.created)
            {
                *lock(&self.force) = None;
                return Ok(());
            }
            if self
                .selected_instance()?
                .is_some_and(|health| identity.matches(&health.instance) && health.active())
            {
                deadline = Instant::now() + Duration::from_secs(8);
            }
            if Instant::now() >= deadline {
                *lock(&self.force) = Some(identity);
                return Err("插件等待关闭超时。可以再次尝试停止，或确认后强制结束。".into());
            }
            sleep(Duration::from_millis(350));
        }
    }

    pub fn stop(&self) -> Result<()> {
        self.with_operation("stopping", || self.shutdown())
    }

    pub fn restart(&self) -> Result<u16> {
        self.with_operation("restarting", || {
            let project = verify_project(&self.project)?;
            let python = python_for(&project);
            if !python_ready(&python, &project) {
                return Err("找不到可用的插件环境，请先处理依赖。".into());
            }
            self.shutdown()?;
            self.launch(&project, &python, None)
        })
    }

    pub fn force_stop(&self) -> Result<()> {
        self.with_operation("stopping", || {
            let identity = lock(&self.force).clone().ok_or("尚未达到强制结束条件")?;
            if self
                .selected_instance()?
                .is_some_and(|health| identity.matches(&health.instance) && health.active())
            {
                return Err("插件还有未完成的任务。".into());
            }
            let process = Process::open(identity.pid, true).ok_or("插件进程已退出或不可访问")?;
            if process.created() != Some(identity.created) {
                return Err("进程身份已变化，无法强制结束。".into());
            }
            process.terminate()?;
            self.wait_for_exit(identity)
        })
    }

    pub fn open_location(&self, target: &str) -> Result<()> {
        let path = match target {
            "logs" => self.logs()?,
            "project" | "terminal" => verify_project(&self.project)?,
            _ => return Err("未知位置".into()),
        };
        if target == "terminal" {
            Command::new("powershell.exe")
                .arg("-NoLogo")
                .current_dir(path)
                .creation_flags(0x00000010)
                .spawn()
                .map_err(diagnostic)?;
        } else {
            Command::new("explorer.exe")
                .arg(path)
                .spawn()
                .map_err(diagnostic)?;
        }
        Ok(())
    }

    pub fn git(&self) -> Result<GitStatus> {
        let project = verify_project(&self.project)?;
        let git = |args: &[&str]| -> Result<String> {
            let out = command("git.exe")
                .env_remove("GIT_DIR")
                .env_remove("GIT_WORK_TREE")
                .env_remove("GIT_INDEX_FILE")
                .args(["--no-optional-locks", "-c", "core.fsmonitor=false", "-C"])
                .arg(&project)
                .args(args)
                .output()
                .map_err(|_| "无法运行 Git，请检查安装。".to_string())?;
            if !out.status.success() {
                return Err("该项目目录没有可读取的 Git 仓库。".into());
            }
            Ok(String::from_utf8_lossy(&out.stdout)
                .trim_end_matches(['\r', '\n'])
                .to_owned())
        };
        let root = git(&["rev-parse", "--show-toplevel"])?;
        if dunce::canonicalize(&root).map_err(diagnostic)? != project {
            return Err("插件目录不是独立的 Git 仓库根目录。".into());
        }
        let data = git(&["status", "--porcelain=v2", "--branch", "-z", "-uall"])?;
        let mut branch = String::new();
        let mut commit = String::new();
        let mut changes = 0;
        let mut records = data.split_terminator('\0');
        while let Some(line) = records.next() {
            if let Some(name) = line.strip_prefix("# branch.head ") {
                branch = if name == "(detached)" {
                    "分离 HEAD".into()
                } else {
                    name.into()
                };
            } else if let Some(value) = line.strip_prefix("# branch.oid ") {
                commit = if value == "(initial)" {
                    "尚无提交".into()
                } else {
                    value.chars().take(8).collect()
                };
            } else if !line.starts_with('#') && !line.is_empty() {
                changes += 1;
                if line.starts_with("2 ") {
                    records.next();
                }
            }
        }
        Ok(GitStatus {
            root,
            branch,
            commit,
            changes,
        })
    }
}
