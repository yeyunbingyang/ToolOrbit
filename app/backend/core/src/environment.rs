use crate::core::Result;
use serde::Serialize;
use std::{
    fs::File,
    io::Read,
    os::windows::process::CommandExt,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Environment {
    id: String,
    name: String,
    status: &'static str,
    path: Option<String>,
    version: Option<String>,
    message: Option<String>,
}

pub fn detect(id: &str) -> Result<Environment> {
    let (name, executable, args): (&str, &str, &[&str]) = match id {
        "java" => ("Java", "java.exe", &["-version"]),
        "python" => ("Python", "python.exe", &["--version"]),
        "node" => ("Node.js", "node.exe", &["--version"]),
        "git" => ("Git", "git.exe", &["--version"]),
        "dotnet" => (".NET", "dotnet.exe", &["--version"]),
        "rust" => ("Rust", "rustc.exe", &["--version"]),
        _ => return Err("未知的运行环境".into()),
    };
    let mut result = Environment {
        id: id.into(),
        name: name.into(),
        status: "missing",
        path: None,
        version: None,
        message: None,
    };
    let path = std::env::var_os("PATH").and_then(|value| {
        std::env::split_paths(&value)
            .map(|dir| dir.join(executable))
            .find(|path| path.is_file())
    });
    let Some(path) = path else {
        return Ok(result);
    };
    result.path = Some(path.to_string_lossy().into_owned());
    let output = tempfile::tempfile().map_err(|error| error.to_string())?;
    let stdout = output.try_clone().map_err(|error| error.to_string())?;
    let stderr = output.try_clone().map_err(|error| error.to_string())?;
    let child = Command::new(&path)
        .args(args)
        .stdin(Stdio::null())
        .stdout(stdout)
        .stderr(stderr)
        .creation_flags(0x08000000)
        .spawn();
    let mut child = match child {
        Ok(child) => child,
        Err(error) => {
            result.status = "error";
            result.message = Some(error.to_string());
            return Ok(result);
        }
    };
    let started = Instant::now();
    let exit = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if started.elapsed() < Duration::from_secs(3) => {
                thread::sleep(Duration::from_millis(50))
            }
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                result.status = "error";
                result.message = Some(error.to_string());
                return Ok(result);
            }
        }
    };
    let Some(exit) = exit else {
        result.status = "timeout";
        result.message = Some("检测超时".into());
        return Ok(result);
    };
    if !exit.success() {
        result.status = "error";
        result.message = Some(format!("检测退出码：{}", exit));
        return Ok(result);
    }
    let mut bytes = Vec::new();
    let mut reader: File = output;
    use std::io::{Seek, SeekFrom};
    reader
        .seek(SeekFrom::Start(0))
        .map_err(|error| error.to_string())?;
    reader
        .take(8192)
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    let text = String::from_utf8_lossy(&bytes);
    let version = text
        .lines()
        .find(|line| !line.trim().is_empty())
        .map(str::trim)
        .unwrap_or("");
    if version.is_empty() {
        result.status = "error";
        result.message = Some("未返回版本信息".into());
    } else {
        result.status = "ready";
        result.version = Some(version.into());
    }
    Ok(result)
}
