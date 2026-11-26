use crate::{
    catalog,
    core::{Core, Result},
    pipe_protocol::{self, Reply, Request},
    runner,
};
use rusqlite::params;
use serde_json::{json, Value};
use std::{
    io, ptr,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::windows::named_pipe::{NamedPipeServer, ServerOptions},
};
use windows_sys::Win32::{
    Foundation::LocalFree,
    Security::{
        Authorization::ConvertStringSecurityDescriptorToSecurityDescriptorW, SECURITY_ATTRIBUTES,
    },
};

fn listener(sid: &str, first: bool) -> io::Result<NamedPipeServer> {
    let descriptor: Vec<u16> = format!("D:P(A;;GA;;;{sid})")
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let mut security = ptr::null_mut();
    if unsafe {
        ConvertStringSecurityDescriptorToSecurityDescriptorW(
            descriptor.as_ptr(),
            1,
            &mut security,
            ptr::null_mut(),
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    let mut attributes = SECURITY_ATTRIBUTES {
        nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: security,
        bInheritHandle: 0,
    };
    let pipe = unsafe {
        ServerOptions::new()
            .first_pipe_instance(first)
            .reject_remote_clients(true)
            .create_with_security_attributes_raw(
                pipe_protocol::pipe_name(sid),
                (&mut attributes as *mut SECURITY_ATTRIBUTES).cast(),
            )
    };
    unsafe {
        LocalFree(security);
    }
    pipe
}

pub fn timestamp() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

pub fn start(core: Arc<Core>, activity: Arc<AtomicU64>) -> io::Result<()> {
    let sid = pipe_protocol::current_sid()?;
    let listening = listener(&sid, true)?;
    tokio::task::spawn(async move {
        let result = serve(core, activity, sid, listening).await;
        if let Err(failure) = result {
            eprintln!("ToolOrbit命令管道：{failure}");
        }
    });
    Ok(())
}

async fn serve(
    core: Arc<Core>, activity: Arc<AtomicU64>, sid: String, mut listening: NamedPipeServer,
) -> io::Result<()> {
    loop {
        listening.connect().await?;
        let client = listening;
        listening = listener(&sid, false)?;
        let (core, activity) = (Arc::clone(&core), Arc::clone(&activity));
        tokio::task::spawn(async move {
            activity.store(timestamp(), Ordering::Relaxed);
            let _ = handle(client, core).await;
            activity.store(timestamp(), Ordering::Relaxed);
        });
    }
}

async fn read_request(client: &mut NamedPipeServer) -> io::Result<Request> {
    let len = client.read_u32_le().await? as usize;
    if len > pipe_protocol::REQUEST_LIMIT {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "请求超出大小上限",
        ));
    }
    let mut bytes = vec![0; len];
    client.read_exact(&mut bytes).await?;
    serde_json::from_slice(&bytes).map_err(io::Error::other)
}

async fn handle(mut client: NamedPipeServer, core: Arc<Core>) -> io::Result<()> {
    let request = tokio::time::timeout(Duration::from_secs(5), read_request(&mut client)).await??;
    let result = tokio::task::spawn_blocking(move || dispatch(&core, request))
        .await
        .map_err(io::Error::other)?;
    let mut bytes = serde_json::to_vec(&Reply::from(result)).map_err(io::Error::other)?;
    if bytes.len() > pipe_protocol::RESPONSE_LIMIT {
        bytes = serde_json::to_vec(&Reply::from(Err("结果超出命令行响应上限".into())))
            .map_err(io::Error::other)?;
    }
    tokio::time::timeout(Duration::from_secs(5), async {
        client.write_u32_le(bytes.len() as u32).await?;
        client.write_all(&bytes).await?;
        client.flush().await
    })
    .await??;
    // 等待客户端关闭句柄，避免销毁服务端时丢弃管道中尚未读取的响应。
    let _ = tokio::time::timeout(Duration::from_secs(2), client.read_u8()).await;
    Ok(())
}

fn audit(
    core: &Core,
    action: &str,
    target: &str,
    operate: impl FnOnce() -> Result<Value>,
) -> Result<Value> {
    let db = catalog::connect(core.data_path())?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS cli_audit (
        id INTEGER PRIMARY KEY, timestamp INTEGER NOT NULL DEFAULT (unixepoch()), operation TEXT NOT NULL,
        target TEXT NOT NULL, result TEXT NOT NULL
    );").map_err(catalog::error)?;
    db.execute(
        "INSERT INTO cli_audit (operation, target, result) VALUES (?1, ?2, 'requested')",
        params![action, target],
    )
    .map_err(catalog::error)?;
    let id = db.last_insert_rowid();
    let result = operate();
    db.execute(
        "UPDATE cli_audit SET result = ?1 WHERE id = ?2",
        params![if result.is_ok() { "ok" } else { "error" }, id],
    )
    .map_err(catalog::error)?;
    result
}

fn dispatch(core: &Core, request: Request) -> Result<Value> {
    let data = core.data_path();
    match request {
        Request::Doctor => Ok(
            json!({ "version": env!("CARGO_PKG_VERSION"), "transport": "windows_named_pipe",
            "scope": "current_user", "catalog": catalog::connect(data).is_ok() }),
        ),
        Request::Resources => catalog::dispatch(data, catalog::Action::List),
        Request::Status => {
            let mut state = runner::dispatch(data, runner::Action::List)?;
            if let Some(runs) = state["runs"].as_array_mut() {
                let mut visible = Vec::new();
                for run in runs.drain(..) {
                    let target = run["target"].as_str().unwrap_or("");
                    let private = match runner::plugin_for_target(data, target)? {
                        Some(id) => crate::privacy::is_private(data, &id)?,
                        None => false,
                    };
                    if !private { visible.push(run); }
                }
                *runs = visible;
            }
            state["baiduPlugin"] = if crate::privacy::is_private(data, "baidu-pan-transfers")? { Value::Null } else { core
                .status()
                .map(|status| json!(status))
                .unwrap_or_else(|message| json!({ "error": message })) };
            Ok(state)
        }
        Request::Logs { id } => {
            let plugin = if id == "baidu-pan-transfers" { Some(id.clone()) } else { runner::plugin_for_target(data, &id)? };
            if let Some(plugin) = plugin { crate::privacy::require_access(data, None, &plugin)?; }
            if id == "baidu-pan-transfers" {
                core.plugin_logs().map(|logs| json!(logs))
            } else {
                runner::dispatch(data, runner::Action::Logs { id })
            }
        }
        Request::Inspect { id } => {
            if let Some(plugin) = runner::plugin_for_target(data, &id)? { crate::privacy::require_access(data, None, &plugin)?; }
            runner::dispatch(data, runner::Action::Inspect { id })
        },
        Request::Start { id, confirmed } => {
            if let Some(plugin) = runner::plugin_for_target(data, &id)? { crate::privacy::require_access(data, None, &plugin)?; }
            let spec = serde_json::from_value(confirmed).map_err(catalog::error)?;
            audit(core, "start", &id, || {
                runner::dispatch(
                    data,
                    runner::Action::Start {
                        id: id.clone(),
                        confirmed: spec,
                    },
                )
            })
        }
        Request::Stop { id, force } => {
            let status = runner::dispatch(data, runner::Action::List)?;
            let runs = status["runs"].as_array().ok_or("运行记录格式错误")?;
            let run = runs
                .iter()
                .find(|run| {
                    (run["id"] == id || run["target"] == id)
                        && matches!(
                            run["state"].as_str(),
                            Some("starting" | "running" | "stopping")
                        )
                })
                .ok_or("没有匹配的受管运行实例")?;
            let run_id = run["id"].as_str().ok_or("实例 ID 无效")?.to_owned();
            if let Some(plugin) = runner::plugin_for_target(data, &run_id)? { crate::privacy::require_access(data, None, &plugin)?; }
            audit(
                core,
                if force { "force_stop" } else { "stop" },
                &run_id,
                || {
                    runner::dispatch(
                        data,
                        runner::Action::Stop {
                            id: run_id.clone(),
                            force,
                        },
                    )
                },
            )
        }
    }
}
