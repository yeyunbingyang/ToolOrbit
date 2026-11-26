#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use toolorbit_core::{assets, baidu_access, bookmarks, catalog, core, environment, metrics, pipe, privacy, runner, web};
use core::{Core, GitStatus, PluginLogs, Preflight, Result, Status};
use serde::Deserialize;
use std::io::Write;
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc,
};
use std::time::Duration;
use tauri::{
    webview::{NewWindowResponse, WebviewBuilder},
    AppHandle, DragDropEvent, Manager, PhysicalPosition, PhysicalSize, Rect, RunEvent, State,
    WebviewEvent, WebviewUrl,
    WebviewWindowBuilder,
};
use web::WebServer;

const PLUGIN_VIEW_PREFIX: &str = "plugin-view-";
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
    privacy_token: Option<String>,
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
    let plugin = if managed == Some(true) {
        runner::plugin_for_target(state.data_path(), &instance_id)?
    } else {
        Some(assets::BUILTIN_ID.to_owned())
    };
    if let Some(plugin) = plugin.as_deref() {
        if let Err(error) = privacy::require_access(state.data_path(), privacy_token.as_deref(), plugin) {
            if let Some(view) = app.get_webview(&format!("{PLUGIN_VIEW_PREFIX}{instance_id}")) {
                view.hide().map_err(|failure| failure.to_string())?;
            }
            return Err(error);
        }
    }
    let label = format!("{PLUGIN_VIEW_PREFIX}{instance_id}");
    let frame_review = plugin.as_deref() == Some("video-frame-review");
    for (other, view) in app.webviews() {
        if other.starts_with(PLUGIN_VIEW_PREFIX) && other != label {
            view.hide().map_err(|error| error.to_string())?;
        }
    }
    let window = app.get_window("main").ok_or("ToolOrbit主窗口已关闭")?;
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
    let builder = WebviewBuilder::new(label.clone(), WebviewUrl::External(url))
        .data_directory(profile)
        .on_navigation(move |url| url.origin() == origin)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .focused(false);
    let builder = if frame_review {
        builder.initialization_script("window.__frameReviewNativeDrop = true;")
    } else {
        builder.disable_drag_drop_handler()
    };
    let view = window
        .add_child(builder, position, size)
        .map_err(|error| error.to_string())?;
    if frame_review {
        view.on_webview_event(move |event| {
            let WebviewEvent::DragDrop(DragDropEvent::Drop { paths, position }) = event else {
                return;
            };
            let Some(view) = app.get_webview(&label) else {
                return;
            };
            let Ok(paths) = serde_json::to_string(paths) else {
                return;
            };
            // Wry 提供 WebView 内的物理坐标，页面用 CSS 像素判断是否落在拖放区。
            let _ = view.eval(format!(
                "(() => {{
                    const target = document.elementFromPoint({} / devicePixelRatio, {} / devicePixelRatio);
                    if (target?.closest('[data-frame-review-folder-drop]')) {{
                        window.dispatchEvent(new CustomEvent('frame-review-folder-drop', {{ detail: {paths} }}));
                    }}
                }})();",
                position.x, position.y,
            ));
        });
    }
    Ok(())
}

#[tauri::command]
async fn open_plugin_browser(state: State<'_, Arc<Core>>) -> Result<()> {
    run(state, |core| { privacy::require_access(core.data_path(), None, assets::BUILTIN_ID)?; core.open_browser() }).await
}

#[tauri::command]
async fn plugin_logs(state: State<'_, Arc<Core>>) -> Result<PluginLogs> {
    run(state, |core| { privacy::require_access(core.data_path(), None, assets::BUILTIN_ID)?; core.plugin_logs() }).await
}

#[tauri::command]
async fn plugin_status(state: State<'_, Arc<Core>>) -> Result<Status> {
    run(state, |core| { privacy::require_access(core.data_path(), None, assets::BUILTIN_ID)?; core.status() }).await
}

#[tauri::command]
async fn git_status(state: State<'_, Arc<Core>>) -> Result<GitStatus> {
    run(state, |core| { privacy::require_access(core.data_path(), None, assets::BUILTIN_ID)?; core.git() }).await
}

#[tauri::command]
async fn inspect_start(state: State<'_, Arc<Core>>) -> Result<Preflight> {
    run(state, |core| { privacy::require_access(core.data_path(), None, assets::BUILTIN_ID)?; core.inspect() }).await
}

#[tauri::command]
async fn start_plugin(
    state: State<'_, Arc<Core>>,
    approved: bool,
    install: bool,
    project: String,
    planned_port: Option<u16>,
) -> Result<()> {
    run(state, move |core| {
        privacy::require_access(core.data_path(), None, assets::BUILTIN_ID)?;
        core.start_with_port(approved, install, &project, planned_port).map(|_| ())
    })
    .await
}

#[tauri::command]
async fn stop_plugin(state: State<'_, Arc<Core>>) -> Result<()> {
    run(state, |core| { privacy::require_access(core.data_path(), None, assets::BUILTIN_ID)?; core.stop() }).await
}

#[tauri::command]
async fn restart_plugin(state: State<'_, Arc<Core>>) -> Result<()> {
    run(state, |core| { privacy::require_access(core.data_path(), None, assets::BUILTIN_ID)?; core.restart().map(|_| ()) }).await
}

#[tauri::command]
async fn force_stop(state: State<'_, Arc<Core>>) -> Result<()> {
    run(state, |core| { privacy::require_access(core.data_path(), None, assets::BUILTIN_ID)?; core.force_stop() }).await
}

#[tauri::command]
async fn open_plugin_location(state: State<'_, Arc<Core>>, target: String) -> Result<()> {
    run(state, move |core| { privacy::require_access(core.data_path(), None, assets::BUILTIN_ID)?; core.open_location(&target) }).await
}

#[tauri::command]
async fn background(state: State<'_, Arc<Core>>) -> Result<String> {
    let background = run(state, Core::background).await;
    // 主界面实际调用 IPC 后再通知外层启动脚本。
    if std::env::var_os("TOOLORBIT_REPORT_READY").is_some() {
        let _ = writeln!(
            std::io::stdout().lock(),
            "TOOLORBIT_UI_READY:{}",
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
async fn baidu(state: State<'_, Arc<Core>>, action: baidu_access::Action, privacy_token: Option<String>) -> Result<serde_json::Value> {
    run(state, move |core| baidu_access::dispatch(core, action, privacy_token.as_deref())).await
}

#[tauri::command]
async fn privacy(state: State<'_, Arc<Core>>, action: privacy::Action) -> Result<serde_json::Value> {
    run(state, move |core| privacy::dispatch(core.data_path(), action)).await
}

#[tauri::command]
async fn system_metrics(state: State<'_, Arc<Core>>, privacy_token: Option<String>) -> Result<metrics::Metrics> {
    run(state, move |core| Ok(metrics::sample(core.data_path(), privacy_token.as_deref()))).await
}

#[tauri::command]
async fn detect_environment(state: State<'_, Arc<Core>>, id: String) -> Result<environment::Environment> {
    run(state, move |_| environment::detect(&id)).await
}

#[tauri::command]
async fn bookmarks(state: State<'_, Arc<Core>>, action: bookmarks::Action) -> Result<serde_json::Value> {
    run(state, move |core| bookmarks::dispatch(core.data_path(), action)).await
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
async fn runtime(state: State<'_, Arc<Core>>, action: runner::Action, privacy_token: Option<String>) -> Result<serde_json::Value> {
    run(state, move |core| {
        runner::dispatch_guarded(core.data_path(), action, privacy_token.as_deref())
    })
    .await
}

#[tauri::command]
async fn assets(state: State<'_, Arc<Core>>, action: assets::Action, privacy_token: Option<String>) -> Result<serde_json::Value> {
    run(state, move |core| assets::run_guarded(core, action, privacy_token.as_deref())).await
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

fn start_web(app: &AppHandle) -> std::io::Result<()> {
    let core = Arc::clone(app.state::<Arc<Core>>().inner());
    let assets = app.clone();
    let exit = app.clone();
    tauri::async_runtime::block_on(async {
        app.state::<WebServer>().start(1421, core, move |path| {
            assets.asset_resolver().get(path.to_owned()).map(|asset| (asset.mime_type, asset.bytes))
        }, move || {
            let handle = exit.clone();
            let _ = exit.run_on_main_thread(move || {
                handle.state::<WebServer>().stop();
                if handle.get_webview_window("main").is_none() { handle.exit(0); }
            });
        }).map(|_| ())
    })
}

fn main() {
    if let Some(code) = toolorbit_core::run_supervisor() {
        std::process::exit(code);
    }
    let web_mode = std::env::args_os().any(|argument| argument == "--web");
    let headless = std::env::args_os().any(|argument| argument == "--core");
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                if args.iter().any(|argument| argument == "--web") {
                    if let Err(error) = start_web(&handle) { eprintln!("{error}"); }
                } else if !args.iter().any(|argument| argument == "--core") {
                    if let Err(error) = open_main_window(&handle) { eprintln!("无法打开ToolOrbit主窗口：{error}"); }
                }
            });
        }))
        .setup(move |app| {
            let (core, data_lock) = toolorbit_core::open_data()?;
            app.manage(data_lock);
            app.manage(Arc::clone(&core));
            app.manage(WebServer::default());
            let activity = Arc::new(AtomicU64::new(pipe::timestamp()));
            let pipe_activity = Arc::clone(&activity);
            tauri::async_runtime::block_on(async { pipe::start(core, pipe_activity) })?;
            if web_mode { start_web(app.handle())?; } else if !headless { open_main_window(app.handle())?; }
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
            baidu,
            privacy,
            system_metrics,
            detect_environment,
            bookmarks,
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
        .expect("无法启动ToolOrbit");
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
