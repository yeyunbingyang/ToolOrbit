use crate::{
    catalog::{error, local_path},
    core::Result,
};
use serde::{Deserialize, Serialize};
use std::{
    net::TcpListener,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

pub const BUILTINS: [Builtin; 3] = [
    Builtin {
        id: "gpt-sovits",
        name: "audio-GPT-SoVITS",
        folder: "audio-GPT-SoVITS",
        port: 9874,
        installer: "script/install-env.bat",
        description: "声音克隆和语音合成工作台",
    },
    Builtin {
        id: "index-tts",
        name: "audio-IndexTTS",
        folder: "audio-IndexTTS",
        port: 7860,
        installer: "script/install-env.bat",
        description: "语音合成与情感控制",
    },
    Builtin {
        id: "qwen3-tts",
        name: "audio-Qwen3-TTS",
        folder: "audio-Qwen3-TTS",
        port: 8000,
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
                snapshot.join("config.json").is_file()
                    && (snapshot.join("model.safetensors").is_file()
                        || snapshot.read_dir().is_ok_and(|files| {
                            files.flatten().any(|file| {
                                file.path()
                                    .extension()
                                    .is_some_and(|ext| ext == "safetensors")
                                    && file.path().is_file()
                            })
                        }))
            })
        }
        _ => false,
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Options {
    pub mode: String,
    pub model: String,
    pub allow_download: bool,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            mode: "official".into(),
            model: MODELS[0].into(),
            allow_download: false,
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

pub fn plugins_dir() -> Result<PathBuf> {
    let exe = std::env::current_exe().map_err(error)?;
    let directory = exe.parent().ok_or("无法定位百工台目录")?;
    Ok(directory
        .ancestors()
        .find(|path| path.join("plugins").is_dir())
        .unwrap_or(directory)
        .join("plugins"))
}

impl Builtin {
    pub fn directory(&self) -> Result<PathBuf> {
        Ok(plugins_dir()?.join(self.folder))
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

    pub fn port_free(&self, port: u16) -> bool {
        let first = if self.id == "gpt-sovits" {
            port.saturating_sub(3)
        } else {
            port
        };
        (first..=port).all(port_free)
    }

    fn ports(&self) -> impl Iterator<Item = u16> {
        let fallback = match self.id {
            "gpt-sovits" => 19800,
            "index-tts" => 20000,
            _ => 20200,
        };
        (self.port..self.port + 100).chain(fallback..fallback + 100)
    }

    pub fn accepts_port(&self, port: u16) -> bool {
        self.ports().any(|candidate| candidate == port)
    }

    pub fn choose_port(&self) -> Result<u16> {
        self.ports()
            .find(|port| self.port_free(*port))
            .ok_or("找不到空闲的本机插件端口".into())
    }
}

pub fn port_free(port: u16) -> bool {
    TcpListener::bind(("127.0.0.1", port)).is_ok()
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
