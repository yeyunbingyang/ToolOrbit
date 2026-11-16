#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod assets;
mod catalog;
mod core;
mod pipe;
mod pipe_protocol;
mod runner;
mod terminal;
mod tts;
mod web;

use core::{Core, GitStatus, PluginLogs, Preflight, Result, Status};
use serde::Deserialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc,
};
use std::time::Duration;
use tauri::{
    webview::{NewWindowResponse, WebviewBuilder},
    AppHandle, Manager, PhysicalPosition, PhysicalSize, Rect, RunEvent, State, WebviewUrl,
    WebviewWindowBuilder,
};
use web::WebServer;

const PLUGIN_VIEW_PREFIX: &str = "plugin-view-";
const LEGACY_DATA_DIR: &str = "local.mytools.ai-global-workbench";
const DATA_IDENTIFIER: &str = "local.mytools.baigong";

fn copy_if_absent(from: &Path, to: &Path) {
    if to.exists() || !from.is_file() {
        return;
    }
    if let Some(parent) = to.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::copy(from, to);
}

fn migrate_legacy_data(data: &Path) {
    let Some(local) = std::env::var_os("LOCALAPPDATA").filter(|path| !path.is_empty()) else {
        return;
    };
    let legacy = PathBuf::from(local).join(LEGACY_DATA_DIR);
    if legacy == data || !legacy.is_dir() {
        return;
    }
    let marker = data.join(".migrated-from-legacy");
    if marker.exists() {
        return;
    }
    let _ = std::fs::create_dir_all(data);
    for name in ["settings.json", "managed-instance.json"] {
        copy_if_absent(&legacy.join(name), &data.join(name));
    }
    if let Ok(entries) = std::fs::read_dir(legacy.join("logs")) {
        for entry in entries.flatten() {
            if entry.file_type().is_ok_and(|kind| kind.is_file()) {
                copy_if_absent(&entry.path(), &data.join("logs").join(entry.file_name()));
            }
        }
    }
    // WebView 主 profile 位于项目 .runtime/webview，不随 identifier 变化，无需迁移。
    // 关键文件就位后才写标记；复制失败时下次启动会重试。旧目录始终保留，便于回滚。
    let ready = ["settings.json", "managed-instance.json"]
        .into_iter()
        .all(|name| !legacy.join(name).is_file() || data.join(name).exists());
    if ready {
        let _ = std::fs::write(marker, LEGACY_DATA_DIR);
    }
}

fn data_dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    if let Some(local) = std::env::var_os("LOCALAPPDATA").filter(|path| !path.is_empty()) {
        let local = PathBuf::from(local);
        if local.is_absolute() {
            return Ok(local.join(&app.config().identifier));
        }
    }
    app.path().app_local_data_dir()
}

async fn run<T: Send + 'static>(
    state: State<'_, Arc<Core>>,
    action: impl FnOnce(&Core) -> Result<T> + Send + 'static,
) -> Result<T> {
    let core = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || action(&core))
        .await
        .map_err(|error| error.to_string())?
}

#[derive(Deserialize)]
struct ViewBounds {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[tauri::command]
async fn set_plugin_view(
    app: AppHandle,
    state: State<'_, Arc<Core>>,
    instance_id: Option<String>,
    bounds: Option<ViewBounds>,
    managed: Option<bool>,
    close: Option<bool>,
) -> Result<()> {
    if close == Some(true) {
        if let Some(id) = instance_id {
            if let Some(view) = app.get_webview(&format!("{PLUGIN_VIEW_PREFIX}{id}")) {
                view.close().map_err(|error| error.to_string())?;
            }
        }
        return Ok(());
    }
    let (Some(instance_id), Some(bounds)) = (instance_id, bounds) else {
        for (label, view) in app.webviews() {
            if label.starts_with(PLUGIN_VIEW_PREFIX) {
                view.hide().map_err(|error| error.to_string())?;
            }
        }
        return Ok(());
    };
    let label = format!("{PLUGIN_VIEW_PREFIX}{instance_id}");
    for (other, view) in app.webviews() {
        if other.starts_with(PLUGIN_VIEW_PREFIX) && other != label {
            view.hide().map_err(|error| error.to_string())?;
        }
    }
    let window = app.get_window("main").ok_or("百工台主窗口已关闭")?;
    let window_size = window.inner_size().map_err(|error| error.to_string())?;
    let x = bounds.x.max(0);
    let y = bounds.y.max(0);
    let position = PhysicalPosition::new(x, y);
    let size = PhysicalSize::new(
        bounds.width.min(window_size.width.saturating_sub(x as u32)),
        bounds
            .height
            .min(window_size.height.saturating_sub(y as u32)),
    );
    if size.width == 0 || size.height == 0 {
        if let Some(view) = app.get_webview(&label) {
            view.hide().map_err(|error| error.to_string())?;
        }
        return Ok(());
    }
    if let Some(view) = app.get_webview(&label) {
        view.set_bounds(Rect {
            position: position.into(),
            size: size.into(),
        })
        .map_err(|error| error.to_string())?;
        return view.show().map_err(|error| error.to_string());
    }
    let profile = state.webview_profile();
    let address = run(state, move |core| {
        if managed == Some(true) {
            return runner::plugin_web_address(core.data_path(), &instance_id);
        }
        let (port, current_id) = core.open()?;
        if current_id != instance_id {
            return Err("插件实例已变化，请重新打开".into());
        }
        Ok(format!("http://127.0.0.1:{port}/"))
    })
    .await?;
    let url = address
        .parse::<tauri::Url>()
        .map_err(|error| error.to_string())?;
    let origin = url.origin();
    let builder = WebviewBuilder::new(label, WebviewUrl::External(url))
        .data_directory(profile)
        .on_navigation(move |url| url.origin() == origin)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .disable_drag_drop_handler()
        .focused(false);
    window
        .add_child(builder, position, size)
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
async fn open_plugin_browser(state: State<'_, Arc<Core>>) -> Result<()> {
    run(state, Core::open_browser).await
}

#[tauri::command]
async fn plugin_logs(state: State<'_, Arc<Core>>) -> Result<PluginLogs> {
    run(state, Core::plugin_logs).await
}

#[tauri::command]
async fn plugin_status(state: State<'_, Arc<Core>>) -> Result<Status> {
    run(state, Core::status).await
}

#[tauri::command]
async fn git_status(state: State<'_, Arc<Core>>) -> Result<GitStatus> {
    run(state, Core::git).await
}

#[tauri::command]
async fn inspect_start(state: State<'_, Arc<Core>>) -> Result<Preflight> {
    run(state, Core::inspect).await
}

#[tauri::command]
async fn start_plugin(
    state: State<'_, Arc<Core>>,
    approved: bool,
    install: bool,
    project: String,
) -> Result<()> {
    run(state, move |core| {
        core.start(approved, install, &project).map(|_| ())
    })
    .await
}

#[tauri::command]
async fn stop_plugin(state: State<'_, Arc<Core>>) -> Result<()> {
    run(state, Core::stop).await
}

#[tauri::command]
async fn restart_plugin(state: State<'_, Arc<Core>>) -> Result<()> {
    run(state, |core| core.restart().map(|_| ())).await
}

#[tauri::command]
async fn force_stop(state: State<'_, Arc<Core>>) -> Result<()> {
    run(state, Core::force_stop).await
}

#[tauri::command]
async fn open_plugin_location(state: State<'_, Arc<Core>>, target: String) -> Result<()> {
    run(state, move |core| core.open_location(&target)).await
}

#[tauri::command]
async fn background(state: State<'_, Arc<Core>>) -> Result<String> {
    let background = run(state, Core::background).await;
    // 主界面实际调用 IPC 后再通知外层启动脚本。
    if std::env::var_os("BAIGONG_REPORT_READY").is_some() {
        let _ = writeln!(
            std::io::stdout().lock(),
            "BAIGONG_UI_READY:{}",
            std::process::id()
        );
    }
    background
}

#[tauri::command]
async fn set_background(state: State<'_, Arc<Core>>, theme: String) -> Result<()> {
    run(state, move |core| core.set_background(theme)).await
}

#[tauri::command]
async fn catalog(
    state: State<'_, Arc<Core>>,
    action: catalog::Action,
) -> Result<serde_json::Value> {
    run(state, move |core| {
        catalog::dispatch(core.data_path(), action)
    })
    .await
}

#[tauri::command]
async fn runtime(state: State<'_, Arc<Core>>, action: runner::Action) -> Result<serde_json::Value> {
    run(state, move |core| {
        runner::dispatch(core.data_path(), action)
    })
    .await
}

#[tauri::command]
async fn assets(state: State<'_, Arc<Core>>, action: assets::Action) -> Result<serde_json::Value> {
    run(state, move |core| assets::run(core, action)).await
}

fn open_main_window(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("main") {
        window.unminimize()?;
        return window.set_focus();
    }
    let profile = app.state::<Arc<Core>>().webview_profile();
    std::fs::create_dir_all(&profile)?;
    WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
        .data_directory(profile)
        .build()?;
    Ok(())
}

fn main() {
    let mut args = std::env::args_os().skip(1);
    if let Some(argument) = args.next() {
        if argument == "--supervise" {
            let result = args
                .next()
                .and_then(|id| id.into_string().ok())
                .ok_or("缺少运行实例 ID")
                .and_then(|id| {
                    let home =
                        std::env::var_os("LOCALAPPDATA").ok_or("缺少 Windows 本机应用数据目录")?;
                    runner::supervise(&PathBuf::from(home).join(DATA_IDENTIFIER), &id).map_err(
                        |failure| {
                            eprintln!("{failure}");
                            "运行实例启动失败"
                        },
                    )
                });
            if result.is_err() {
                std::process::exit(1);
            }
            return;
        }
    }
    let web_mode = std::env::args_os().any(|argument| argument == "--web");
    let headless = std::env::args_os().any(|argument| argument == "--core");
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                if args.iter().any(|argument| argument == "--web") {
                    if let Err(error) = handle.state::<WebServer>().start(&handle) {
                        eprintln!("{error}");
                    }
                } else if !args.iter().any(|argument| argument == "--core") {
                    if let Err(error) = open_main_window(&handle) {
                        eprintln!("无法打开百工台主窗口：{error}");
                    }
                }
            });
        }))
        .setup(move |app| {
            let data = data_dir(app.handle())?;
            migrate_legacy_data(&data);
            let core = Arc::new(Core::new(data).map_err(std::io::Error::other)?);
            app.manage(Arc::clone(&core));
            app.manage(WebServer::default());
            let activity = Arc::new(AtomicU64::new(pipe::timestamp()));
            pipe::start(core, Arc::clone(&activity));
            if web_mode {
                app.state::<WebServer>().start(app.handle())?;
            } else if !headless {
                open_main_window(app.handle())?;
            }
            if headless {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    loop {
                        tokio::time::sleep(Duration::from_secs(15)).await;
                        if pipe::timestamp().saturating_sub(activity.load(Ordering::Relaxed)) < 120
                        {
                            continue;
                        }
                        if handle.get_webview_window("main").is_none()
                            && !handle.state::<WebServer>().active()
                        {
                            handle.exit(0);
                            break;
                        }
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            plugin_status,
            git_status,
            inspect_start,
            start_plugin,
            set_plugin_view,
            open_plugin_browser,
            plugin_logs,
            stop_plugin,
            restart_plugin,
            force_stop,
            open_plugin_location,
            background,
            set_background,
            catalog,
            runtime,
            assets
        ])
        .build(tauri::generate_context!())
        .expect("无法启动百工台");
    app.run(|app, event| {
        if let RunEvent::ExitRequested {
            code: None, api, ..
        } = event
        {
            // 桌面窗口关闭后，已启动的网页入口仍然可用。
            if app.state::<WebServer>().active() {
                api.prevent_exit();
            }
        }
    });
}
