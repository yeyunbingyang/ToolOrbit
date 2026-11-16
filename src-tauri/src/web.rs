use crate::{
    assets, catalog,
    core::{Core, Result},
    runner,
};
use http_body_util::{BodyExt, Full, Limited};
use hyper::{
    body::{Bytes, Incoming},
    header,
    server::conn::http1,
    service::service_fn,
    Method, Request, Response, StatusCode,
};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    convert::Infallible,
    io,
    net::TcpListener,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::{async_runtime, AppHandle, Manager};

const AUTHORITY: &str = "127.0.0.1:1421";
const ORIGIN: &str = "http://127.0.0.1:1421";
type WebResponse = Response<Full<Bytes>>;

#[derive(Default)]
pub struct WebServer(Mutex<Option<async_runtime::JoinHandle<()>>>);

impl WebServer {
    pub fn active(&self) -> bool {
        self.0.lock().unwrap().is_some()
    }

    pub fn start(&self, app: &AppHandle) -> io::Result<()> {
        let mut task = self.0.lock().unwrap();
        if task.is_some() {
            return Ok(());
        }
        let listener = TcpListener::bind(AUTHORITY).map_err(|error| {
            io::Error::new(
                error.kind(),
                format!("无法监听百工台网页服务 {ORIGIN}：{error}"),
            )
        })?;
        listener.set_nonblocking(true)?;
        let app = app.clone();
        *task = Some(async_runtime::spawn(async move {
            let listener = tokio::net::TcpListener::from_std(listener).expect("已配置非阻塞监听");
            loop {
                match listener.accept().await {
                    Ok((stream, _)) => {
                        let app = app.clone();
                        async_runtime::spawn(async move {
                            let stop = AtomicBool::new(false);
                            let service = service_fn(|request| handle(&app, request, &stop));
                            let _ = http1::Builder::new()
                                .keep_alive(false)
                                .timer(TokioTimer::new())
                                .header_read_timeout(Duration::from_secs(5))
                                .serve_connection(TokioIo::new(stream), service)
                                .await;
                            // 先把响应发送给浏览器，再关闭监听或退出进程。
                            if stop.load(Ordering::Relaxed) {
                                let handle = app.clone();
                                let _ = app.run_on_main_thread(move || {
                                    handle.state::<WebServer>().stop();
                                    if handle.get_webview_window("main").is_none() {
                                        handle.exit(0);
                                    }
                                });
                            }
                        });
                    }
                    Err(_) => tokio::time::sleep(Duration::from_millis(200)).await,
                }
            }
        }));
        Ok(())
    }

    fn stop(&self) {
        if let Some(task) = self.0.lock().unwrap().take() {
            task.abort();
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "command", content = "args", rename_all = "snake_case")]
enum WebCommand {
    Background,
    SetBackground {
        theme: String,
    },
    PluginStatus,
    GitStatus,
    InspectStart,
    StartPlugin {
        approved: bool,
        install: bool,
        project: String,
    },
    OpenPluginBrowser,
    PluginLogs,
    StopPlugin,
    RestartPlugin,
    ForceStop,
    OpenPluginLocation {
        target: String,
    },
    StopWeb,
    Catalog {
        action: catalog::Action,
    },
    Runtime {
        action: runner::Action,
    },
    Assets {
        action: assets::Action,
    },
}

impl WebCommand {
    fn run(self, core: &Core) -> Result<Value> {
        match self {
            Self::Background => core.background().map(|value| json!(value)),
            Self::SetBackground { theme } => core.set_background(theme).map(|_| Value::Null),
            Self::PluginStatus => core.status().map(|value| json!(value)),
            Self::GitStatus => core.git().map(|value| json!(value)),
            Self::InspectStart => core.inspect().map(|value| json!(value)),
            Self::StartPlugin {
                approved,
                install,
                project,
            } => core.start(approved, install, &project).map(|_| Value::Null),
            Self::OpenPluginBrowser => core.open_browser().map(|_| Value::Null),
            Self::PluginLogs => core.plugin_logs().map(|value| json!(value)),
            Self::StopPlugin => core.stop().map(|_| Value::Null),
            Self::RestartPlugin => core.restart().map(|_| Value::Null),
            Self::ForceStop => core.force_stop().map(|_| Value::Null),
            Self::OpenPluginLocation { target } => core.open_location(&target).map(|_| Value::Null),
            Self::StopWeb => Ok(Value::Null),
            Self::Catalog { action } => catalog::dispatch(core.data_path(), action),
            Self::Runtime { action } => runner::dispatch(core.data_path(), action),
            Self::Assets { action } => assets::run(core, action),
        }
    }
}

fn respond(status: StatusCode, mime: &str, body: impl Into<Bytes>) -> WebResponse {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::CONTENT_SECURITY_POLICY, "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src http://127.0.0.1:*; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
        .body(Full::new(body.into()))
        .expect("响应头由程序生成")
}

fn json_response(status: StatusCode, body: Value) -> WebResponse {
    respond(status, "application/json", body.to_string())
}

fn error(status: StatusCode, message: &str) -> WebResponse {
    json_response(status, json!({ "error": message }))
}

async fn handle(
    app: &AppHandle,
    request: Request<Incoming>,
    stop: &AtomicBool,
) -> std::result::Result<WebResponse, Infallible> {
    let host = request.headers().get(header::HOST);
    if !host.is_some_and(|host| host == AUTHORITY) || request.uri().authority().is_some() {
        return Ok(error(StatusCode::FORBIDDEN, "请使用百工台本机地址访问"));
    }
    let response = match (request.method(), request.uri().path()) {
        (&Method::GET, "/health") => json_response(
            StatusCode::OK,
            json!({ "service": "baigong", "processId": std::process::id() }),
        ),
        (&Method::POST, "/api/command" | "/api/catalog/import" | "/api/plugin/config") => {
            command(app, request, stop).await
        }
        (&Method::GET, path) => asset(app, path),
        _ => error(StatusCode::NOT_FOUND, "地址不存在"),
    };
    Ok(response)
}

async fn command(app: &AppHandle, request: Request<Incoming>, stop: &AtomicBool) -> WebResponse {
    // 本机地址也可能收到其他网页发起的请求，只有本页同源 JSON 请求能调用接口。
    if !request
        .headers()
        .get(header::ORIGIN)
        .is_some_and(|origin| origin == ORIGIN)
        || !request
            .headers()
            .get(header::CONTENT_TYPE)
            .is_some_and(|mime| mime == "application/json")
    {
        return error(StatusCode::FORBIDDEN, "请求来源或格式无效");
    }
    let import_route = request.uri().path() == "/api/catalog/import";
    let plugin_route = request.uri().path() == "/api/plugin/config";
    let limit = if import_route {
        catalog::IMPORT_LIMIT
    } else if plugin_route {
        1024 * 1024
    } else {
        32 * 1024
    };
    let body = tokio::time::timeout(
        Duration::from_secs(5),
        Limited::new(request.into_body(), limit).collect(),
    )
    .await;
    let Ok(Ok(body)) = body else {
        return error(StatusCode::BAD_REQUEST, "无法读取请求内容");
    };
    let Ok(command) = serde_json::from_slice::<WebCommand>(&body.to_bytes()) else {
        return error(StatusCode::BAD_REQUEST, "未知操作或无效参数");
    };
    if import_route
        != matches!(
            command,
            WebCommand::Catalog {
                action: catalog::Action::Import { .. }
            }
        )
    {
        return error(StatusCode::BAD_REQUEST, "命令与接口不匹配");
    }
    if plugin_route
        != matches!(
            command,
            WebCommand::Assets {
                action: assets::Action::SavePluginConfig { .. }
            }
        )
    {
        return error(StatusCode::BAD_REQUEST, "命令与接口不匹配");
    }
    if matches!(command, WebCommand::StopWeb) {
        stop.store(true, Ordering::Relaxed);
        return json_response(StatusCode::OK, Value::Null);
    }
    let core = Arc::clone(app.state::<Arc<Core>>().inner());
    match async_runtime::spawn_blocking(move || command.run(&core)).await {
        Ok(Ok(value)) => json_response(StatusCode::OK, value),
        Ok(Err(message)) => error(StatusCode::CONFLICT, &message),
        Err(_) => error(StatusCode::INTERNAL_SERVER_ERROR, "百工台操作执行失败"),
    }
}

fn asset(app: &AppHandle, path: &str) -> WebResponse {
    let path = if path == "/" { "/index.html" } else { path };
    // 前端资源均使用 ASCII 文件名。只解析构建资源，避免开发模式从任意路径读文件。
    let static_path =
        path == "/index.html" || path.starts_with("/assets/") || path.starts_with("/backgrounds/");
    if static_path
        && !path.contains("..")
        && path
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"/.-_".contains(&byte))
    {
        if let Some(asset) = app.asset_resolver().get(path.to_owned()) {
            return respond(StatusCode::OK, &asset.mime_type, asset.bytes);
        }
    }
    error(StatusCode::NOT_FOUND, "资源不存在")
}
