use serde::Serialize;
use std::sync::{Mutex, OnceLock};
use std::{collections::HashMap, path::Path, time::Instant};
use windows_sys::Win32::{Foundation::FILETIME, System::{SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX}, Threading::GetSystemTimes}};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Metrics {
    cpu_percent: Option<f64>,
    memory_used: Option<u64>,
    memory_total: Option<u64>,
    gpu_percent: Option<f64>,
    gpu_memory_used: Option<u64>,
    gpu_memory_total: Option<u64>,
    processes: HashMap<String, ProcessMetrics>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProcessMetrics { cpu_percent: Option<f64>, memory_used: Option<u64>, gpu_percent: Option<f64>, gpu_memory_used: Option<u64> }

fn ticks(value: FILETIME) -> u64 {
    (u64::from(value.dwHighDateTime) << 32) | u64::from(value.dwLowDateTime)
}

pub fn sample(data: &Path, token: Option<&str>) -> Metrics {
    static PREVIOUS: OnceLock<Mutex<Option<(u64, u64)>>> = OnceLock::new();
    let mut idle = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
    let mut kernel = idle;
    let mut user = idle;
    let cpu_percent = if unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) } != 0 {
        let idle = ticks(idle);
        let total = ticks(kernel).saturating_add(ticks(user));
        let mut previous = PREVIOUS.get_or_init(|| Mutex::new(None)).lock().unwrap_or_else(|error| error.into_inner());
        let value = previous.and_then(|(old_idle, old_total)| {
            let elapsed = total.checked_sub(old_total)?;
            let idle_elapsed = idle.checked_sub(old_idle)?;
            (elapsed > 0).then_some((1.0 - idle_elapsed as f64 / elapsed as f64).clamp(0.0, 1.0) * 100.0)
        });
        *previous = Some((idle, total));
        value
    } else { None };
    let mut memory: MEMORYSTATUSEX = unsafe { std::mem::zeroed() };
    memory.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
    let (memory_used, memory_total) = if unsafe { GlobalMemoryStatusEx(&mut memory) } != 0 {
        (Some(memory.ullTotalPhys.saturating_sub(memory.ullAvailPhys)), Some(memory.ullTotalPhys))
    } else { (None, None) };
    let gpu = crate::gpu_metrics::snapshot();
    Metrics { cpu_percent, memory_used, memory_total, gpu_percent: gpu.usage, gpu_memory_used: gpu.memory_used, gpu_memory_total: gpu.memory_total, processes: sample_processes(data, token, &gpu) }
}

fn sample_processes(data: &Path, token: Option<&str>, gpu: &crate::gpu_metrics::GpuMetrics) -> HashMap<String, ProcessMetrics> {
    use windows_sys::Win32::{Foundation::CloseHandle, System::{ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS}, Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION}}};
    static PREVIOUS: OnceLock<Mutex<HashMap<String, (u64, Instant)>>> = OnceLock::new();
    let mut result = HashMap::new();
    let Ok(db) = crate::catalog::connect(data) else { return result; };
    let Ok(mut query) = db.prepare("SELECT id, pid, created FROM process_runs WHERE state IN ('starting', 'running', 'stopping') AND pid IS NOT NULL AND created IS NOT NULL") else { return result; };
    let Ok(rows) = query.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, u32>(1)?, row.get::<_, i64>(2)?))) else { return result; };
    let mut previous = PREVIOUS.get_or_init(|| Mutex::new(HashMap::new())).lock().unwrap_or_else(|error| error.into_inner());
    let mut current = HashMap::new();
    let now = Instant::now();
    let processors = std::thread::available_parallelism().map(|count| count.get()).unwrap_or(1) as f64;
    for (id, pid, expected) in rows.flatten() {
        match crate::runner::plugin_for_target(data, &id) {
            Ok(Some(plugin)) if crate::privacy::require_access(data, token, &plugin).is_err() => continue,
            Err(_) => continue,
            _ => {}
        }
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if handle.is_null() { continue; }
        let mut start: FILETIME = unsafe { std::mem::zeroed() };
        let (mut exit, mut kernel, mut user) = (start, start, start);
        let valid = unsafe { GetProcessTimes(handle, &mut start, &mut exit, &mut kernel, &mut user) } != 0 && ticks(start) == expected as u64 && ticks(exit) == 0;
        if valid {
            let total = ticks(kernel).saturating_add(ticks(user));
            let cpu_percent = previous.get(&id).and_then(|(old, time)| {
                let seconds = now.duration_since(*time).as_secs_f64();
                let elapsed = total.checked_sub(*old)?;
                (seconds > 0.0).then_some((elapsed as f64 / 10_000_000.0 / seconds / processors * 100.0).clamp(0.0, 100.0))
            });
            let mut memory: PROCESS_MEMORY_COUNTERS = unsafe { std::mem::zeroed() };
            memory.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
            let memory_used = (unsafe { K32GetProcessMemoryInfo(handle, &mut memory, memory.cb) } != 0).then_some(memory.WorkingSetSize as u64);
            current.insert(id.clone(), (total, now));
            let gpu_process = gpu.processes.get(&pid).filter(|item| item.created == Some(expected));
            result.insert(id, ProcessMetrics { cpu_percent, memory_used, gpu_percent: gpu_process.and_then(|item| item.usage), gpu_memory_used: gpu_process.and_then(|item| item.memory_used) });
        }
        unsafe { CloseHandle(handle); }
    }
    *previous = current;
    result
}
