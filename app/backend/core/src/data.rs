use crate::{core::Core, runner};
use std::{
    fs::{File, OpenOptions},
    io,
    path::{Path, PathBuf},
    sync::Arc,
};

const LEGACY_DATA_DIR: &str = "local.mytools.ai-global-workbench";
const PREVIOUS_DATA_DIR: &str = "local.mytools.baigong";
const DATA_IDENTIFIER: &str = "local.mytools.toolorbit";

fn migrate_previous_data(data: &Path) -> std::io::Result<()> {
    let previous = data.with_file_name(PREVIOUS_DATA_DIR);
    if previous.is_dir() && !data.exists() {
        // 整体迁移数据库及其伴随文件，避免复制出不完整的数据库。
        std::fs::rename(&previous, data)?;
    }
    Ok(())
}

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

fn local_data() -> io::Result<PathBuf> {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .ok_or_else(|| io::Error::other("无法定位 Windows 本机应用数据目录"))
}

pub fn open_data() -> io::Result<(Arc<Core>, File)> {
    let local = local_data()?;
    std::fs::create_dir_all(&local)?;
    let lock = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(local.join("local.mytools.toolorbit.lock"))?;
    lock.try_lock().map_err(|error| {
        io::Error::other(format!("无法锁定 ToolOrbit 数据，请关闭其他实例：{error}"))
    })?;
    let data = local.join(DATA_IDENTIFIER);
    migrate_previous_data(&data)?;
    migrate_legacy_data(&data);
    Ok((Arc::new(Core::new(data).map_err(io::Error::other)?), lock))
}

pub fn run_supervisor() -> Option<i32> {
    let mut args = std::env::args().skip(1);
    if args.next().as_deref() != Some("--supervise") {
        return None;
    }
    let result = (|| {
        let run = args.next().ok_or("缺少运行实例 ID")?;
        let local = local_data().map_err(|error| error.to_string())?;
        runner::supervise(&local.join(DATA_IDENTIFIER), &run)
    })();
    Some(match result {
        Ok(()) => 0,
        Err(error) => {
            eprintln!("{error}");
            1
        }
    })
}
