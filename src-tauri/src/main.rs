#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod core;

use core::{Core, GitStatus, PluginLogs, Preflight, Result, Status};
use serde::Deserialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{
    webview::{NewWindowResponse, WebviewBuilder},
    AppHandle, Manager, PhysicalPosition, PhysicalSize, Rect, State, WebviewUrl,
    WebviewWindowBuilder,
};

const PLUGIN_VIEW_PREFIX: &str = "plugin-baidu-";
const LEGACY_DATA_DIR: &str = "local.mytools.ai-global-workbench";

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

fn close_plugin_views(app: &AppHandle) -> Result<()> {
    for (label, view) in app.webviews() {
        if label.starts_with(PLUGIN_VIEW_PREFIX) {
            view.close().map_err(|error| error.to_string())?;
        }
    }
    Ok(())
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
) -> Result<()> {
    let (Some(instance_id), Some(bounds)) = (instance_id, bounds) else {
        for (label, view) in app.webviews() {
            if label.starts_with(PLUGIN_VIEW_PREFIX) {
                view.hide().map_err(|error| error.to_string())?;
            }
        }
        return Ok(());
    };
    let label = format!("{PLUGIN_VIEW_PREFIX}{instance_id}");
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
    let (port, current_id) = run(state, Core::open).await?;
    if current_id != instance_id {
        return Err("插件实例已变化，请重新打开".into());
    }
    close_plugin_views(&app)?;
    let url = format!("http://127.0.0.1:{port}/")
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
async fn stop_plugin(app: AppHandle, state: State<'_, Arc<Core>>) -> Result<()> {
    run(state, Core::stop).await?;
    close_plugin_views(&app)
}

#[tauri::command]
async fn restart_plugin(state: State<'_, Arc<Core>>) -> Result<()> {
    run(state, |core| core.restart().map(|_| ())).await
}

#[tauri::command]
async fn force_stop(app: AppHandle, state: State<'_, Arc<Core>>) -> Result<()> {
    run(state, Core::force_stop).await?;
    close_plugin_views(&app)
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

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let data = data_dir(app.handle())?;
            migrate_legacy_data(&data);
            let core = Core::new(data).map_err(std::io::Error::other)?;
            let profile = core.webview_profile();
            std::fs::create_dir_all(&profile)?;
            app.manage(Arc::new(core));
            let window = &app.config().app.windows[0];
            WebviewWindowBuilder::from_config(app.handle(), window)?
                .data_directory(profile)
                .build()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                // 插件进程独立运行，退出时只关闭百工台拥有的窗口。
                window.app_handle().exit(0);
            }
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
            set_background
        ])
        .run(tauri::generate_context!())
        .expect("无法启动百工台");
}
