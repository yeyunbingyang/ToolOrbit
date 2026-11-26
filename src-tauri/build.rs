fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "plugin_status",
            "git_status",
            "inspect_start",
            "start_plugin",
            "set_plugin_view",
            "open_plugin_browser",
            "plugin_logs",
            "stop_plugin",
            "restart_plugin",
            "force_stop",
            "open_plugin_location",
            "background",
            "set_background",
            "catalog",
            "runtime",
            "assets",
            "baidu",
            "privacy",
            "system_metrics",
            "detect_environment",
            "bookmarks",
        ]),
    ))
    .expect("ToolOrbit 权限配置无效");
}
