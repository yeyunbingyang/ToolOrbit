use serde::{Deserialize, Serialize};
use std::{collections::HashMap, os::windows::process::CommandExt, process::{Command, Stdio}, sync::{Mutex, OnceLock}, thread, time::{Duration, Instant}};

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuMetrics {
    pub usage: Option<f64>,
    pub memory_used: Option<u64>,
    pub memory_total: Option<u64>,
    #[serde(skip)]
    pub processes: HashMap<u32, GpuProcess>,
}

#[derive(Clone, Default)]
pub struct GpuProcess { pub usage: Option<f64>, pub memory_used: Option<u64>, pub created: Option<i64> }

#[derive(Deserialize)]
struct Row { name: String, value: u64 }
#[derive(Deserialize)]
struct Counters { engines: Vec<Row>, adapters: Vec<Row>, processes: Vec<Row> }

pub fn snapshot() -> GpuMetrics {
    static STATE: OnceLock<Mutex<GpuMetrics>> = OnceLock::new();
    static WORKER: OnceLock<()> = OnceLock::new();
    static LAST_REQUEST: OnceLock<Mutex<Instant>> = OnceLock::new();
    let state = STATE.get_or_init(|| Mutex::new(GpuMetrics::default()));
    let requested = LAST_REQUEST.get_or_init(|| Mutex::new(Instant::now()));
    *requested.lock().unwrap_or_else(|error| error.into_inner()) = Instant::now();
    WORKER.get_or_init(|| {
        thread::spawn(|| loop {
            let elapsed = LAST_REQUEST.get().unwrap().lock().unwrap_or_else(|error| error.into_inner()).elapsed();
            if elapsed > Duration::from_secs(10) {
                *STATE.get().unwrap().lock().unwrap_or_else(|error| error.into_inner()) = GpuMetrics::default();
                thread::sleep(Duration::from_secs(1));
                continue;
            }
            if let Some(result) = collect() {
                *STATE.get().unwrap().lock().unwrap_or_else(|error| error.into_inner()) = result;
            } else {
                *STATE.get().unwrap().lock().unwrap_or_else(|error| error.into_inner()) = GpuMetrics::default();
            }
            thread::sleep(Duration::from_secs(3));
        });
    });
    state.lock().unwrap_or_else(|error| error.into_inner()).clone()
}

fn collect() -> Option<GpuMetrics> {
    let system = std::env::var_os("SystemRoot")?;
    let executable = std::path::Path::new(&system).join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let script = "$ErrorActionPreference='Stop'; $OutputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); $e=@(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | ForEach-Object { @{name=$_.Name;value=[long]$_.UtilizationPercentage} }); $a=@(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory | ForEach-Object { @{name=$_.Name;value=[long]$_.DedicatedUsage} }); $p=@(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory | ForEach-Object { @{name=$_.Name;value=[long]$_.DedicatedUsage} }); @{engines=$e;adapters=$a;processes=$p} | ConvertTo-Json -Compress -Depth 4";
    let output = tempfile::tempfile().ok()?;
    let mut child = Command::new(executable).args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script])
        .stdin(Stdio::null()).stdout(output.try_clone().ok()?).stderr(Stdio::null()).creation_flags(0x08000000).spawn().ok()?;
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(_)) | Err(_) => return None,
            Ok(None) if start.elapsed() < Duration::from_secs(10) => thread::sleep(Duration::from_millis(100)),
            Ok(None) => { let _ = child.kill(); let _ = child.wait(); return None; }
        }
    }
    use std::io::{Read, Seek, SeekFrom};
    let mut output = output;
    output.seek(SeekFrom::Start(0)).ok()?;
    let mut bytes = Vec::new();
    output.take(4 * 1024 * 1024).read_to_end(&mut bytes).ok()?;
    let counters: Counters = serde_json::from_slice(&bytes).ok()?;
    let mut engine_totals: HashMap<String, u64> = HashMap::new();
    let mut result = GpuMetrics::default();
    for row in counters.engines {
        let Some((pid, engine)) = parse_engine(&row.name) else { continue; };
        *engine_totals.entry(engine.to_owned()).or_default() += row.value;
        let process = result.processes.entry(pid).or_default();
        process.usage = Some(process.usage.unwrap_or(0.0).max(row.value as f64).min(100.0));
    }
    result.usage = engine_totals.values().copied().max().map(|value| value.min(100) as f64);
    result.memory_used = (!counters.adapters.is_empty()).then(|| counters.adapters.iter().map(|row| row.value).sum());
    result.memory_total = dedicated_memory();
    for row in counters.processes {
        let Some(pid) = parse_pid(&row.name) else { continue; };
        let process = result.processes.entry(pid).or_default();
        process.memory_used = Some(process.memory_used.unwrap_or(0).saturating_add(row.value));
    }
    for (pid, process) in &mut result.processes { process.created = crate::runner::identity(*pid); }
    Some(result)
}

fn dedicated_memory() -> Option<u64> {
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE};
    let factory: IDXGIFactory1 = unsafe { CreateDXGIFactory1().ok()? };
    let mut index = 0;
    let mut total = 0_u64;
    let mut found = false;
    while let Ok(adapter) = unsafe { factory.EnumAdapters1(index) } {
        index += 1;
        let description = unsafe { adapter.GetDesc1().ok()? };
        if description.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0 { continue; }
        if description.DedicatedVideoMemory > 0 {
            found = true;
            total = total.saturating_add(description.DedicatedVideoMemory as u64);
        }
    }
    found.then_some(total)
}

fn parse_pid(name: &str) -> Option<u32> { name.strip_prefix("pid_")?.split('_').next()?.parse().ok() }
fn parse_engine(name: &str) -> Option<(u32, &str)> { Some((parse_pid(name)?, name.split_once("_luid_")?.1)) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_gpu_engine_identity() {
        assert_eq!(parse_engine("pid_42_luid_0x123_phys_0_eng_1_engtype_3D"), Some((42, "0x123_phys_0_eng_1_engtype_3D")));
        assert_eq!(parse_engine("invalid"), None);
    }
    #[test]
    #[ignore = "依赖本机 GPU 性能计数器"]
    fn local_counters_return_gpu_metrics() {
        let result = collect().expect("无法读取 GPU 性能计数器");
        assert!(result.memory_used.is_some());
        assert!(result.usage.is_some());
        assert!(result.memory_total.is_some_and(|value| value > 0));
    }
}
