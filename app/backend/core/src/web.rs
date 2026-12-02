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
    time::{Duration, Instant},
};
type WebResponse = Response<Full<Bytes>>;
type Assets = dyn Fn(&str) -> Option<(String, Vec<u8>)> + Send + Sync;

#[derive(Default)]
pub struct WebServer(Mutex<Option<(u16, tokio::task::JoinHandle<()>)>>);

impl WebServer {
    pub fn active(&self) -> bool {
        self.0.lock().unwrap().is_some()
    }

    pub fn start(
        &self, port: u16, core: Arc<Core>,
        assets: impl Fn(&str) -> Option<(String, Vec<u8>)> + Send + Sync + 'static,
        on_stop: impl Fn() + Send + Sync + 'static,
    ) -> io::Result<u16> {
        let mut task = self.0.lock().unwrap();
        if let Some((port, _)) = task.as_ref() {
            return Ok(*port);
        }
        let listener = TcpListener::bind(("127.0.0.1", port))?;
        listener.set_nonblocking(true)?;
        let port = listener.local_addr()?.port();
        let listener = tokio::net::TcpListener::from_std(listener)?;
        let authority = Arc::new(format!("127.0.0.1:{port}"));
        let assets: Arc<Assets> = Arc::new(assets);
        let on_stop = Arc::new(on_stop);
        eprintln!("[服务] 网页服务已就绪：http://{authority}/");
        *task = Some((port, tokio::task::spawn(async move {
            loop {
                match listener.accept().await {
                    Ok((stream, _)) => {
                        let (core, authority, assets, on_stop) = (core.clone(), authority.clone(), assets.clone(), on_stop.clone());
                        tokio::task::spawn(async move {
                            let stop = AtomicBool::new(false);
                            let service = service_fn(|request| handle(&core, &authority, assets.as_ref(), request, &stop));
                            let _ = http1::Builder::new()
                                .keep_alive(false)
                                .timer(TokioTimer::new())
                                .header_read_timeout(Duration::from_secs(5))
                                .serve_connection(TokioIo::new(stream), service)
                                .await;
                            // 先把响应发送给浏览器，再关闭监听或退出进程。
                            if stop.load(Ordering::Relaxed) {
                                on_stop();
                            }
                        });
                    }
                    Err(_) => tokio::time::sleep(Duration::from_millis(200)).await,
                }
            }
        })));
        Ok(port)
    }

    pub fn stop(&self) {
        if let Some((_, task)) = self.0.lock().unwrap().take() {
            task.abort();
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "command", content = "args", rename_all = "snake_case")]
enum WebCommand {
    Baidu { action: crate::baidu_access::Action, #[serde(default, rename = "privacyToken")] privacy_token: Option<String> },
    Privacy { action: crate::privacy::Action },
    SystemMetrics { #[serde(default, rename = "privacyToken")] privacy_token: Option<String> },
    DetectEnvironment { id: String },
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
        #[serde(default, rename = "plannedPort")]
        planned_port: Option<u16>,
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
    Bookmarks {
        action: crate::bookmarks::Action,
    },
    Runtime {
        action: runner::Action,
        #[serde(default, rename = "privacyToken")]
        privacy_token: Option<String>,
    },
    Assets {
        action: assets::Action,
        #[serde(default, rename = "privacyToken")]
        privacy_token: Option<String>,
    },
}

impl WebCommand {
    fn run(self, core: &Core) -> Result<Value> {
        if matches!(&self, Self::PluginStatus | Self::GitStatus | Self::InspectStart | Self::StartPlugin { .. }
            | Self::OpenPluginBrowser | Self::PluginLogs | Self::StopPlugin | Self::RestartPlugin
            | Self::ForceStop | Self::OpenPluginLocation { .. }) {
            crate::privacy::require_access(core.data_path(), None, assets::BUILTIN_ID)?;
        }
        match self {
            Self::Baidu { action, privacy_token } => crate::baidu_access::dispatch(core, action, privacy_token.as_deref()),
            Self::Privacy { action } => crate::privacy::dispatch(core.data_path(), action),
            Self::SystemMetrics { privacy_token } => Ok(json!(crate::metrics::sample(core.data_path(), privacy_token.as_deref()))),
            Self::DetectEnvironment { id } => crate::environment::detect(&id).map(|value| json!(value)),
            Self::Background => core.background().map(|value| json!(value)),
            Self::SetBackground { theme } => core.set_background(theme).map(|_| Value::Null),
            Self::PluginStatus => core.status().map(|value| json!(value)),
            Self::GitStatus => core.git().map(|value| json!(value)),
            Self::InspectStart => core.inspect().map(|value| json!(value)),
            Self::StartPlugin {
                approved,
                install,
                project,
                planned_port,
            } => core.start_with_port(approved, install, &project, planned_port).map(|_| Value::Null),
            Self::OpenPluginBrowser => core.open_browser().map(|_| Value::Null),
            Self::PluginLogs => core.plugin_logs().map(|value| json!(value)),
            Self::StopPlugin => core.stop().map(|_| Value::Null),
            Self::RestartPlugin => core.restart().map(|_| Value::Null),
            Self::ForceStop => core.force_stop().map(|_| Value::Null),
            Self::OpenPluginLocation { target } => core.open_location(&target).map(|_| Value::Null),
            Self::StopWeb => Ok(Value::Null),
            Self::Catalog { action } => catalog::dispatch(core.data_path(), action),
            Self::Bookmarks { action } => crate::bookmarks::dispatch(core.data_path(), action),
            Self::Runtime { action, privacy_token } => runner::dispatch_guarded(core.data_path(), action, privacy_token.as_deref()),
            Self::Assets { action, privacy_token } => assets::run_guarded(core, action, privacy_token.as_deref()),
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
    core: &Arc<Core>,
    authority: &str,
    assets: &Assets,
    request: Request<Incoming>,
    stop: &AtomicBool,
) -> std::result::Result<WebResponse, Infallible> {
    let started = Instant::now();
    let method = request.method().clone();
    let path = request.uri().path().to_owned();
    let host = request.headers().get(header::HOST);
    if !host.is_some_and(|host| host == authority) || request.uri().authority().is_some() {
        eprintln!(
            "[请求] {} {} {} → 403 · {:.1} ms",
            crate::pipe::timestamp(), method, path, started.elapsed().as_secs_f64() * 1000.0
        );
        return Ok(error(StatusCode::FORBIDDEN, "请使用ToolOrbit本机地址访问"));
    }
    let response = match (request.method(), request.uri().path()) {
        (&Method::GET, "/health") => json_response(
            StatusCode::OK,
            json!({ "service": "toolorbit", "processId": std::process::id() }),
        ),
        (&Method::POST, "/api/command" | "/api/catalog/import" | "/api/plugin/config" | "/api/bookmarks") => {
            command(core, &format!("http://{authority}"), request, stop).await
        }
        (&Method::GET, path) => asset(assets, path),
        _ => error(StatusCode::NOT_FOUND, "地址不存在"),
    };
    eprintln!(
        "[请求] {} {} {} → {} · {:.1} ms",
        crate::pipe::timestamp(), method, path, response.status().as_u16(),
        started.elapsed().as_secs_f64() * 1000.0
    );
    Ok(response)
}

async fn command(core: &Arc<Core>, origin: &str, request: Request<Incoming>, stop: &AtomicBool) -> WebResponse {
    // 本机地址也可能收到其他网页发起的请求，只有本页同源 JSON 请求能调用接口。
    if !request
        .headers()
        .get(header::ORIGIN)
        .is_some_and(|header| header == origin)
        || !request
            .headers()
            .get(header::CONTENT_TYPE)
            .is_some_and(|mime| mime == "application/json")
    {
        return error(StatusCode::FORBIDDEN, "请求来源或格式无效");
    }
    let import_route = request.uri().path() == "/api/catalog/import";
    let plugin_route = request.uri().path() == "/api/plugin/config";
    let bookmark_route = request.uri().path() == "/api/bookmarks";
    let limit = if import_route || bookmark_route {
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
    if bookmark_route != matches!(command, WebCommand::Bookmarks { .. }) {
        return error(StatusCode::BAD_REQUEST, "命令与接口不匹配");
    }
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
                action: assets::Action::SavePluginConfig { .. }, ..
            }
        )
    {
        return error(StatusCode::BAD_REQUEST, "命令与接口不匹配");
    }
    if matches!(command, WebCommand::StopWeb) {
        stop.store(true, Ordering::Relaxed);
        return json_response(StatusCode::OK, Value::Null);
    }
    let core = Arc::clone(core);
    match tokio::task::spawn_blocking(move || command.run(&core)).await {
        Ok(Ok(value)) => json_response(StatusCode::OK, value),
        Ok(Err(message)) => error(StatusCode::CONFLICT, &message),
        Err(_) => error(StatusCode::INTERNAL_SERVER_ERROR, "ToolOrbit操作执行失败"),
    }
}

fn asset(assets: &Assets, path: &str) -> WebResponse {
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
        if let Some((mime, bytes)) = assets(path) {
            return respond(StatusCode::OK, &mime, bytes);
        }
    }
    error(StatusCode::NOT_FOUND, "资源不存在")
}
