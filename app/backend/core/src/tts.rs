use crate::{
    catalog::{error, local_path},
    core::Result,
};
use serde::{Deserialize, Serialize};
use std::{
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

pub const BUILTINS: [Builtin; 3] = [
    Builtin {
        id: "gpt-sovits",
        name: "audio-GPT-SoVITS",
        folder: "audio-GPT-SoVITS",
        port: 28713,
        installer: "script/install-env.bat",
        description: "声音克隆和语音合成工作台",
    },
    Builtin {
        id: "index-tts",
        name: "audio-IndexTTS",
        folder: "audio-IndexTTS",
        port: 28706,
        installer: "script/install-env.bat",
        description: "语音合成与情感控制",
    },
    Builtin {
        id: "qwen3-tts",
        name: "audio-Qwen3-TTS",
        folder: "audio-Qwen3-TTS",
        port: 28707,
        installer: "script/install-env.bat",
        description: "多语言语音合成与声音设计",
    },
];
pub const MODELS: [&str; 5] = [
    "0.6B-Base",
    "1.7B-Base",
    "0.6B-CustomVoice",
    "1.7B-CustomVoice",
    "1.7B-VoiceDesign",
];

pub fn index_aux_ready(path: &Path) -> bool {
    let cache = path.join(".runtime/index-tts/checkpoints/hf_cache");
    cache
        .join("w2v-bert-2.0")
        .read_dir()
        .ok()
        .and_then(|mut entries| entries.next())
        .is_some()
        && [
            "semantic_codec_model.safetensors",
            "campplus_cn_common.bin",
            "bigvgan/config.json",
            "bigvgan/bigvgan_generator.pt",
        ]
        .iter()
        .all(|name| cache.join(name).is_file())
}

pub fn needs_model_download(id: &str, path: &Path, model: &str) -> bool {
    match id {
        "gpt-sovits" => {
            let models = path.join(".runtime/gpt-sovits/GPT_SoVITS/pretrained_models");
            [
                "v2Pro/s2Gv2Pro.pth",
                "v2Pro/s2Gv2ProPlus.pth",
                "s1v3.ckpt",
                "chinese-hubert-base",
                "chinese-roberta-wwm-ext-large",
            ]
            .iter()
            .any(|name| !models.join(name).exists())
        }
        "index-tts" => {
            !path
                .join(".runtime/index-tts/checkpoints/config.yaml")
                .is_file()
                || !index_aux_ready(path)
        }
        "qwen3-tts" => {
            let model = path.join(format!(
                ".runtime/model-cache/models--Qwen--Qwen3-TTS-12Hz-{model}"
            ));
            let revision = std::fs::read_to_string(model.join("refs/main")).ok();
            !revision.is_some_and(|revision| {
                let snapshot = model.join("snapshots").join(revision.trim());
                let has_weights = |directory: &Path| {
                    directory.read_dir().is_ok_and(|files| {
                        files.flatten().any(|file| {
                            let path = file.path();
                            path.extension().is_some_and(|ext| ext == "safetensors") && path.is_file()
                        })
                    })
                };
                let tokenizer = snapshot.join("speech_tokenizer");
                snapshot.join("config.json").is_file()
                    && snapshot.join("generation_config.json").is_file()
                    && tokenizer.join("config.json").is_file()
                    && has_weights(&snapshot)
                    && has_weights(&tokenizer)
            })
        }
        _ => false,
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Options {
    pub model: String,
    pub allow_download: bool,
    pub parameters: std::collections::BTreeMap<String, String>,
    #[serde(skip_serializing)]
    pub parameter_schema: Option<Vec<crate::assets::LaunchParameter>>,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            model: MODELS[0].into(),
            allow_download: false,
            parameters: Default::default(),
            parameter_schema: None,
        }
    }
}

pub struct Builtin {
    pub id: &'static str,
    pub name: &'static str,
    folder: &'static str,
    pub port: u16,
    installer: &'static str,
    pub description: &'static str,
}

pub fn by_id(id: &str) -> Option<&'static Builtin> {
    BUILTINS.iter().find(|item| item.id == id)
}

pub(crate) fn app_roots() -> Result<(PathBuf, PathBuf)> {
    let exe = std::env::current_exe().map_err(error)?;
    let directory = exe.parent().ok_or("无法定位ToolOrbit目录")?;
    let root = directory
        .ancestors()
        .find(|path| path.join("modules/apps").is_dir() || path.join("plugins").is_dir())
        .unwrap_or(directory);
    Ok((root.join("modules/apps"), root.join("plugins")))
}

fn project_directory_in(plugins: &Path, folder: &str) -> PathBuf {
    ["public", "private"]
        .into_iter()
        .map(|space| plugins.join(space).join(folder))
        .find(|path| path.is_dir())
        .unwrap_or_else(|| plugins.join(folder))
}

pub(crate) fn project_directory(folder: &str) -> Result<PathBuf> {
    let (apps, legacy) = app_roots()?;
    let path = project_directory_in(&apps, folder);
    if path.is_dir() {
        return Ok(path);
    }
    let old_path = project_directory_in(&legacy, folder);
    Ok(if old_path.is_dir() { old_path } else { path })
}

impl Builtin {
    pub fn directory(&self) -> Result<PathBuf> {
        project_directory(self.folder)
    }

    pub fn missing(&self, path: &Path) -> Option<&'static str> {
        if !path.is_dir() {
            return Some("项目源码目录缺失");
        }
        let required: &[&str] = match self.id {
            "gpt-sovits" => &[
                "script/launch-webui.ps1",
                "start-webui-wrapper.py",
                ".runtime/gpt-sovits/webui.py",
                ".runtime/conda-env/python.exe",
            ],
            "index-tts" => &[
                "script/launch-webui.ps1",
                "webui-wrapper.py",
                "prepare-runtime.py",
                ".runtime/index-tts/webui.py",
            ],
            _ => &[
                ".runtime/venv/Scripts/python.exe",
                ".runtime/Qwen3-TTS/qwen_tts/__init__.py",
            ],
        };
        if required.iter().any(|file| !path.join(file).is_file()) {
            return Some("运行环境或启动入口缺失");
        }
        if self.id == "index-tts"
            && find_in_path("uv.exe").is_none()
            && !path.join(".runtime/uv-env/Scripts/uv.exe").is_file()
        {
            return Some("未找到 uv.exe");
        }
        None
    }

    pub fn can_prepare(&self, path: &Path) -> bool {
        path.join(self.installer).is_file()
    }

    pub fn prepare(&self) -> Result<()> {
        let path = self.directory()?;
        if !self.can_prepare(&path) {
            return Err("未找到原安装入口".into());
        }
        let script = local_path(&path.join(self.installer).to_string_lossy())?;
        // 安装仍在插件原本的交互窗口运行。
        Command::new(script)
            .current_dir(path)
            .creation_flags(0x10)
            .spawn()
            .map_err(error)?;
        Ok(())
    }

}

pub fn plugin_port_block(id: &str, port: u16) -> std::ops::RangeInclusive<u16> {
    let first = if id == "gpt-sovits" {
        port.saturating_sub(3)
    } else {
        port
    };
    first..=port
}

pub fn find_in_path(name: &str) -> Option<PathBuf> {
    std::env::var_os("PATH")
        .into_iter()
        .flat_map(|value| std::env::split_paths(&value).collect::<Vec<_>>())
        .filter(|path| path.is_absolute())
        .map(|path| path.join(name))
        .find(|path| path.is_file())
}

pub fn qwen_check(python: &Path, root: &Path, cache: &Path) -> Result<()> {
    let mut child = Command::new(python)
        .args([
            "-c",
            "import qwen_tts, torch; raise SystemExit(0 if torch.cuda.is_available() else 1)",
        ])
        .env("PYTHONPATH", root.join(".runtime/Qwen3-TTS"))
        .env("TMP", cache)
        .env("TEMP", cache)
        .env("TORCHINDUCTOR_CACHE_DIR", cache)
        .env("PYTHONDONTWRITEBYTECODE", "1")
        .env("HF_HUB_OFFLINE", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x08000000)
        .spawn()
        .map_err(error)?;
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
    loop {
        if let Some(status) = child.try_wait().map_err(error)? {
            return if status.success() {
                Ok(())
            } else {
                Err("Qwen3-TTS 导入失败或 CUDA 不可用，请检查原安装环境".into())
            };
        }
        if std::time::Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Qwen3-TTS 环境检查超时".into());
        }
        std::thread::sleep(std::time::Duration::from_millis(120));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn qwen_download_is_required_until_the_speech_tokenizer_is_cached() {
        let root = tempfile::tempdir().unwrap();
        let model = "1.7B-CustomVoice";
        let cache = root.path().join(format!(
            ".runtime/model-cache/models--Qwen--Qwen3-TTS-12Hz-{model}"
        ));
        let snapshot = cache.join("snapshots/revision");
        let tokenizer = snapshot.join("speech_tokenizer");
        std::fs::create_dir_all(cache.join("refs")).unwrap();
        std::fs::create_dir_all(&tokenizer).unwrap();
        std::fs::write(cache.join("refs/main"), "revision").unwrap();
        for file in ["config.json", "generation_config.json", "model.safetensors"] {
            std::fs::write(snapshot.join(file), "").unwrap();
        }
        assert!(needs_model_download("qwen3-tts", root.path(), model));
        std::fs::write(tokenizer.join("config.json"), "").unwrap();
        assert!(needs_model_download("qwen3-tts", root.path(), model));
        std::fs::write(tokenizer.join("model.safetensors"), "").unwrap();
        assert!(!needs_model_download("qwen3-tts", root.path(), model));
    }

    #[test]
    fn resolves_current_plugin_roots_and_keeps_legacy_fallback() {
        let root = tempfile::tempdir().unwrap();
        assert_eq!(project_directory_in(root.path(), "example"), root.path().join("example"));
        let private = root.path().join("private/example");
        std::fs::create_dir_all(&private).unwrap();
        assert_eq!(project_directory_in(root.path(), "example"), private);
        let public = root.path().join("public/example");
        std::fs::create_dir_all(&public).unwrap();
        assert_eq!(project_directory_in(root.path(), "example"), public);
    }
}
