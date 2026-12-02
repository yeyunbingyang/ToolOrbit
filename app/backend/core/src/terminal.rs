use crate::{
    catalog::error,
    core::Result,
    runner::{self, Handle, Spec},
};
use base64::{engine::general_purpose::STANDARD, Engine};
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, VecDeque},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
    time::{Duration, Instant},
};
use windows_sys::Win32::System::JobObjects::{AssignProcessToJobObject, TerminateJobObject};

const OUTPUT_LIMIT: usize = 1024 * 1024;
const CHUNK_LIMIT: usize = 12 * 1024;
type Sessions = HashMap<String, Arc<Session>>;
static SESSIONS: LazyLock<Mutex<Sessions>> = LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Request {
    List,
    Read { id: String, offset: u64 },
    Input { id: String, text: String },
    Resize { id: String, rows: u16, cols: u16 },
    Close { id: String },
}

struct Output {
    buffer: VecDeque<u8>,
    end: u64,
    finished: bool,
}

struct Session {
    target: String,
    label: String,
    data: PathBuf,
    created: Instant,
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    child: Mutex<Box<dyn Child + Send + Sync>>,
    job: Mutex<Handle>,
    output: Mutex<Output>,
}

// Job 句柄只在本进程持有，由会话锁保护访问和关闭。
unsafe impl Send for Handle {}

fn sessions() -> std::sync::MutexGuard<'static, Sessions> {
    SESSIONS.lock().unwrap_or_else(|error| error.into_inner())
}

fn exited(session: &Session) -> Option<u32> {
    session
        .child
        .lock()
        .unwrap()
        .try_wait()
        .ok()
        .flatten()
        .map(|status| status.exit_code())
}

pub fn blocks_plugin(id: &str) -> bool {
    sessions().values().any(|session| {
        (session.target == format!("plugin:{id}")
            || session.target == format!("plugin-action:prepare:{id}"))
            && exited(session).is_none()
    })
}

fn command(spec: &Spec) -> Result<CommandBuilder> {
    let mut command = if let Some(batch_line) = &spec.batch_line {
        // CMD 的 /s /c 参数采用特殊引号规则。用编码后的 PowerShell 命令传递已校验的参数。
        let args = batch_line
            .strip_prefix("/d /v:off /s /c \"")
            .and_then(|line| line.strip_suffix('"'))
            .ok_or("批处理参数格式无效")?;
        let command = format!(
            "& {}; exit $LASTEXITCODE",
            args.split('"')
                .skip(1)
                .step_by(2)
                .map(|arg| format!("'{}'", arg.replace('\'', "''")))
                .collect::<Vec<_>>()
                .join(" ")
        );
        let encoded = STANDARD.encode(
            command
                .encode_utf16()
                .flat_map(u16::to_le_bytes)
                .collect::<Vec<_>>(),
        );
        let system_root = std::env::var_os("SystemRoot").ok_or("无法定位 Windows 系统目录")?;
        let mut shell = CommandBuilder::new(
            PathBuf::from(system_root).join("System32/WindowsPowerShell/v1.0/powershell.exe"),
        );
        shell.args(["-NoProfile", "-EncodedCommand", &encoded]);
        shell
    } else {
        let mut command = CommandBuilder::new(&spec.program);
        command.args(&spec.args);
        command
    };
    command.cwd(&spec.directory);
    Ok(command)
}

pub fn open(data: &Path, target: &str, spec: &Spec) -> Result<Value> {
    let mut sessions = sessions();
    if let Some((id, _)) = sessions.iter().find(|(_, session)| {
        session.data == data && session.target == target && exited(session).is_none()
    }) {
        return Ok(json!({ "sessionId": id }));
    }
    let now = Instant::now();
    sessions.retain(|_, session| {
        exited(session).is_none() || now.duration_since(session.created) < Duration::from_secs(600)
    });
    if sessions.len() >= 24 {
        return Err("终端会话已达上限，请先关闭旧会话".into());
    }
    let id = uuid::Uuid::new_v4().simple().to_string();
    let pair = native_pty_system()
        .openpty(PtySize {
            rows: 25,
            cols: 90,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(error)?;
    let mut reader = pair.master.try_clone_reader().map_err(error)?;
    let writer = pair.master.take_writer().map_err(error)?;
    let job = runner::job(&id)?;
    let mut process = pair.slave.spawn_command(command(spec)?).map_err(error)?;
    drop(pair.slave);
    let handle = process.as_raw_handle().ok_or("无法取得终端进程句柄")?;
    if unsafe { AssignProcessToJobObject(job.0, handle) } == 0 {
        let failure = std::io::Error::last_os_error();
        let _ = process.kill();
        return Err(error(failure));
    }
    let session = Arc::new(Session {
        target: target.into(),
        label: spec.label.clone(),
        data: data.to_path_buf(),
        created: now,
        master: Mutex::new(pair.master),
        writer: Mutex::new(writer),
        child: Mutex::new(process),
        job: Mutex::new(job),
        output: Mutex::new(Output {
            buffer: VecDeque::new(),
            end: 0,
            finished: false,
        }),
    });
    let output = Arc::downgrade(&session);
    std::thread::spawn(move || {
        let mut bytes = [0; 4096];
        while let Ok(count) = reader.read(&mut bytes) {
            if count == 0 {
                break;
            }
            let Some(session) = output.upgrade() else {
                return;
            };
            let mut stream = session.output.lock().unwrap();
            stream.buffer.extend(&bytes[..count]);
            stream.end += count as u64;
            let overflow = stream.buffer.len().saturating_sub(OUTPUT_LIMIT);
            stream.buffer.drain(..overflow);
        }
        if let Some(session) = output.upgrade() {
            session.output.lock().unwrap().finished = true;
        }
    });
    sessions.insert(id.clone(), session);
    Ok(json!({ "sessionId": id }))
}

pub fn dispatch(data: &Path, request: Request) -> Result<Value> {
    if matches!(request, Request::List) {
        return Ok(json!(sessions().iter().filter(|(_, session)| session.data == data).map(|(id, session)| {
            json!({ "id": id, "target": session.target, "label": session.label, "exitCode": exited(session) })
        }).collect::<Vec<_>>()));
    }
    let id = match &request {
        Request::Read { id, .. }
        | Request::Input { id, .. }
        | Request::Resize { id, .. }
        | Request::Close { id } => id,
        Request::List => unreachable!(),
    };
    let session = sessions()
        .get(id)
        .filter(|session| session.data == data)
        .cloned()
        .ok_or("终端会话已关闭")?;
    match request {
        Request::Read { offset, .. } => {
            let stream = session.output.lock().unwrap();
            let first = stream.end - stream.buffer.len() as u64;
            let start = offset.clamp(first, stream.end);
            let bytes: Vec<_> = stream
                .buffer
                .iter()
                .skip((start - first) as usize)
                .take(CHUNK_LIMIT)
                .copied()
                .collect();
            let cursor = start + bytes.len() as u64;
            Ok(
                json!({ "data": STANDARD.encode(&bytes), "offset": cursor, "reset": offset < first,
                "exitCode": if (stream.finished || bytes.is_empty()) && cursor == stream.end { exited(&session) } else { None } }),
            )
        }
        Request::Input { text, .. } => {
            if text.len() > 4096 {
                return Err("终端输入过长".into());
            }
            let mut writer = session.writer.lock().unwrap();
            writer
                .write_all(text.as_bytes())
                .and_then(|_| writer.flush())
                .map_err(error)?;
            Ok(Value::Null)
        }
        Request::Resize { rows, cols, .. } => {
            session
                .master
                .lock()
                .unwrap()
                .resize(PtySize {
                    rows: rows.clamp(4, 250),
                    cols: cols.clamp(12, 400),
                    pixel_width: 0,
                    pixel_height: 0,
                })
                .map_err(error)?;
            Ok(Value::Null)
        }
        Request::Close { .. } => {
            unsafe {
                TerminateJobObject(session.job.lock().unwrap().0, 1);
            }
            sessions().remove(id);
            Ok(Value::Null)
        }
        Request::List => unreachable!(),
    }
}

pub fn dispatch_guarded(data: &Path, request: Request, token: Option<&str>) -> Result<Value> {
    if matches!(request, Request::List) {
        let list = dispatch(data, request)?;
        let mut visible = Vec::new();
        for item in list.as_array().ok_or("终端列表格式无效")? {
            if let Some(plugin) = runner::plugin_for_target(data, item["target"].as_str().unwrap_or(""))? {
                if crate::privacy::is_private(data, &plugin)? && !token.is_some_and(|value| crate::privacy::authorized(data, value)) { continue; }
            }
            visible.push(item.clone());
        }
        return Ok(json!(visible));
    }
    let id = match &request {
        Request::Read { id, .. } | Request::Input { id, .. } | Request::Resize { id, .. } | Request::Close { id } => id,
        Request::List => unreachable!(),
    };
    let session = sessions().get(id).filter(|session| session.data == data).cloned().ok_or("终端会话已关闭")?;
    if let Some(plugin) = runner::plugin_for_target(data, &session.target)? {
        crate::privacy::require_access(data, token, &plugin)?;
    }
    dispatch(data, request)
}
