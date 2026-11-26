use super::{error, local_path, Result};
use std::{path::PathBuf, sync::Mutex};
use windows::{
    core::{w, HRESULT, HSTRING},
    Win32::{
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
        },
        UI::Shell::{
            Common::COMDLG_FILTERSPEC, FileOpenDialog, IFileOpenDialog, IShellItem,
            SHCreateItemFromParsingName, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM,
            FOS_NODEREFERENCELINKS, FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, SIGDN_FILESYSPATH,
        },
    },
};

struct Apartment;

impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

pub fn choose(directory: bool, location: String) -> Result<Option<PathBuf>> {
    static DIALOG: Mutex<()> = Mutex::new(());
    let _guard = DIALOG.try_lock().map_err(|_| "已有路径选择窗口打开")?;
    // 文件选择窗口需要独立的单线程 COM 单元，由系统窗口处理输入。
    std::thread::Builder::new()
        .spawn(move || choose_in_apartment(directory, &location))
        .map_err(error)?
        .join()
        .map_err(|_| "无法打开系统路径选择窗口")?
}

fn choose_in_apartment(directory: bool, location: &str) -> Result<Option<PathBuf>> {
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE)
            .ok()
            .map_err(error)?;
        let _apartment = Apartment;
        let dialog: IFileOpenDialog =
            CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).map_err(error)?;
        let options = dialog.GetOptions().map_err(error)? | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST;
        if directory {
            dialog
                .SetOptions(options | FOS_PICKFOLDERS)
                .map_err(error)?;
            dialog.SetTitle(w!("选择文件夹")).map_err(error)?;
        } else {
            dialog
                .SetOptions(options | FOS_FILEMUSTEXIST | FOS_NODEREFERENCELINKS)
                .map_err(error)?;
            dialog.SetTitle(w!("选择程序或脚本")).map_err(error)?;
            dialog
                .SetFileTypes(&[
                    COMDLG_FILTERSPEC {
                        pszName: w!("程序或脚本"),
                        pszSpec: w!("*.exe;*.lnk;*.cmd;*.bat;*.ps1;*.py;*.js;*.mjs;*.cjs;*.dll"),
                    },
                    COMDLG_FILTERSPEC {
                        pszName: w!("所有文件"),
                        pszSpec: w!("*.*"),
                    },
                ])
                .map_err(error)?;
        }
        if let Ok(path) = local_path(location) {
            if let Some(folder) = path.ancestors().find(|candidate| candidate.is_dir()) {
                let item: windows::core::Result<IShellItem> =
                    SHCreateItemFromParsingName(&HSTRING::from(folder.as_os_str()), None);
                if let Ok(item) = item {
                    let _ = dialog.SetFolder(&item);
                }
            }
        }
        if let Err(failure) = dialog.Show(None) {
            // HRESULT_FROM_WIN32(ERROR_CANCELLED)
            if failure.code() == HRESULT(0x800704C7_u32 as i32) {
                return Ok(None);
            }
            return Err(error(failure));
        }
        let selected = dialog.GetResult().map_err(error)?;
        let native_path = selected.GetDisplayName(SIGDN_FILESYSPATH).map_err(error)?;
        let path = native_path.to_string();
        CoTaskMemFree(Some(native_path.0.cast()));
        local_path(&path.map_err(error)?).map(Some)
    }
}
