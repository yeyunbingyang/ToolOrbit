use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{io, os::windows::ffi::OsStrExt, path::Path, ptr};
use windows_sys::Win32::{
    Foundation::{CloseHandle, LocalFree},
    Security::{
        Authorization::ConvertSidToStringSidW, GetTokenInformation, TokenUser, TOKEN_QUERY,
        TOKEN_USER,
    },
    System::Threading::{
        CreateProcessW, GetCurrentProcess, OpenProcessToken, CREATE_BREAKAWAY_FROM_JOB, CREATE_NO_WINDOW, PROCESS_INFORMATION,
        STARTUPINFOW,
    },
};

pub const REQUEST_LIMIT: usize = 32 * 1024;
pub const RESPONSE_LIMIT: usize = 16 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Request {
    Doctor,
    Resources,
    Status,
    Logs { id: String },
    Inspect { id: String },
    Start { id: String, confirmed: Value },
    Stop { id: String, force: bool },
}

#[derive(Deserialize, Serialize)]
pub struct Reply {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl From<Result<Value, String>> for Reply {
    fn from(result: Result<Value, String>) -> Self {
        match result {
            Ok(data) => Self {
                ok: true,
                data: Some(data),
                error: None,
            },
            Err(error) => Self {
                ok: false,
                data: None,
                error: Some(error),
            },
        }
    }
}

pub fn current_sid() -> io::Result<String> {
    let mut token = ptr::null_mut();
    if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) } == 0 {
        return Err(io::Error::last_os_error());
    }
    let mut size = 0;
    unsafe {
        GetTokenInformation(token, TokenUser, ptr::null_mut(), 0, &mut size);
    }
    let mut buffer = vec![0usize; (size as usize).div_ceil(size_of::<usize>())];
    let status = unsafe {
        GetTokenInformation(
            token,
            TokenUser,
            buffer.as_mut_ptr().cast(),
            size,
            &mut size,
        )
    };
    let result = if status == 0 {
        Err(io::Error::last_os_error())
    } else {
        let information = unsafe { &*buffer.as_ptr().cast::<TOKEN_USER>() };
        let mut text = ptr::null_mut();
        if unsafe { ConvertSidToStringSidW(information.User.Sid, &mut text) } == 0 {
            Err(io::Error::last_os_error())
        } else {
            let mut length = 0;
            unsafe {
                while *text.add(length) != 0 {
                    length += 1;
                }
                let value = String::from_utf16_lossy(std::slice::from_raw_parts(text, length));
                LocalFree(text.cast());
                Ok(value)
            }
        }
    };
    unsafe {
        CloseHandle(token);
    }
    result
}

pub fn pipe_name(sid: &str) -> String {
    format!(r"\\.\pipe\toolorbit-{sid}")
}

pub fn start_detached(app: &Path, trusted_arguments: &str) -> io::Result<()> {
    let application: Vec<u16> = app.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut command: Vec<u16> = format!("\"{}\" {trusted_arguments}", app.display())
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let mut startup: STARTUPINFOW = unsafe { std::mem::zeroed() };
    startup.cb = size_of::<STARTUPINFOW>() as u32;
    let mut process: PROCESS_INFORMATION = unsafe { std::mem::zeroed() };
    // 避免后台进程继承启动器的输出句柄，让 PowerShell 管道及时结束。
    let flags = if std::env::var_os("TOOLORBIT_LAUNCHER_JOB").is_some() {
        CREATE_NO_WINDOW | CREATE_BREAKAWAY_FROM_JOB
    } else {
        CREATE_NO_WINDOW
    };
    let ok = unsafe {
        CreateProcessW(
            application.as_ptr(),
            command.as_mut_ptr(),
            ptr::null(),
            ptr::null(),
            0,
            flags,
            ptr::null(),
            ptr::null(),
            &startup,
            &mut process,
        )
    };
    if ok == 0 {
        return Err(io::Error::last_os_error());
    }
    unsafe {
        CloseHandle(process.hThread);
        CloseHandle(process.hProcess);
    }
    Ok(())
}
