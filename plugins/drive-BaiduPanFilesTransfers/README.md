# BaiduPanFilesTransfers 双端工作台

Windows 综合入口为 [`drive-BaiduPanFilesTransfers.bat`](./drive-BaiduPanFilesTransfers.bat)。独立操作位于 `script/`。

本项目基于 [BaiduPanFilesTransfers 上游源码](https://github.com/hxz393/BaiduPanFilesTransfers) 改造，提供 Windows 桌面端和仅本机访问的 WebUI。两端共用登录状态和任务进度，支持批量转存、链接检测与批量分享。

## 运行

需要 Windows、Python 3.10 或更新版本。自动登录还需要安装 Google Chrome。

```powershell
python -m pip install -r requirements.txt
python BaiduPanFilesTransfers.py
```

桌面窗口右上角可打开 WebUI。若只需 WebUI，运行 `python BaiduPanFilesTransfers.py --web`，启动后会自动打开浏览器访问 `http://127.0.0.1:8765`。服务固定监听 `127.0.0.1:8765`，端口被占用时会报错。

也可以直接双击 `script/start.bat` 快速启动：首次运行会自动检查并安装依赖，无需手动执行上面的 pip 命令；仅 WebUI 可双击 `script/start-web.bat`，或命令行 `script/start.bat --web`。

接入 AI 全局工作台时，可用 `--web --no-browser --port 0` 启动服务，由系统分配本机端口。控制台会读取本机服务的运行记录和健康状态。桌面端与 Web 模式共用单实例锁，已经运行时请打开现有实例。

上游发布页的 EXE 不包含此改造。原单文件 PyInstaller 命令也未包含 WebUI 静态资源；当前版本请从源码运行。

## 登录

### 接入已有 Chrome

此方式沿用 SupJav Live 的 Chrome 远程调试授权流程，无需安装扩展，也无需复制 Cookie：

1. 在要接管的日常 Chrome 打开 `chrome://inspect/#remote-debugging`，启用远程调试，并在 Chrome 的授权提示中允许。WebUI 的「打开 Chrome 授权页」按钮可代为打开该地址。
2. 点击 WebUI 或桌面端的「检测 Chrome 登录」。程序通过 Playwright 连接已授权的 Chrome，只取适用于百度网盘的会话 Cookie，并用 `get_bdstoken` 验证；检测不会打开标签页，也不会保存凭证。界面会显示已登录、未检测到有效登录或需要授权。
3. 确认已登录后点击「接入已有 Chrome」，程序验证并将凭证存入 Windows 凭证库。
4. 如果当前 Chrome 尚未登录百度网盘，接入操作会在该 Chrome 新开一个百度网盘标签页，等待你自行完成登录。接入完成或取消后只关闭这个新标签页并断开程序连接，不关闭 Chrome 或修改其他标签页。

验证通过的凭证保存在 Windows 凭证库。下次启动会先验证已保存的凭证；若凭证过期，但 Chrome 仍登录百度网盘，再点击「接入已有 Chrome」即可更新。Chrome 授权关闭或浏览器重启后，需要按第 1 步重新授权。

若检测提示“已发现 Chrome 调试端口，但接管超时”，请查看 Chrome 是否弹出新的远程调试授权提示并允许；没有提示时，在授权页关闭后重新启用远程调试，再重试检测。检测只显示状态，不会在页面或 API 响应中返回 Cookie。

### 独立窗口备用登录

点击「在独立窗口中登录」，在程序打开的 Chrome 窗口中完成百度登录。程序检测到可用会话后会自行验证并接入；无需提供百度账号密码。该备用窗口使用一次性配置目录，退出后清理。`config.ini` 仅保存上次使用的目录。

第一次启动时，若旧版 `config.ini` 中有明文 Cookie，程序会将其迁入系统凭证库并从配置文件移除。迁移失败时会提示用户，旧文件将保留供恢复。自动登录无法使用时，可展开「手动 Cookie」输入区。

## 使用

- **批量转存：** 每行输入一个百度网盘分享链接，可在链接后附四位提取码，或使用 `?pwd=abcd`。目标目录留空时保存到根目录；不存在的目标目录会自动创建。
- **链接检测：** 使用同样的链接输入格式，只检查可用性，不执行转存。
- **批量分享：** 填写来源目录，选择分享期限和固定或随机提取码；目录中的每个文件分别生成一条分享链接。
- **指定目录：** 开启后，可在链接前写子目录名，例如 `课程A https://pan.baidu.com/s/分享标识 abcd`。普通链接按序号建立子目录。
- **目录历史：** 目标目录输入框会记住最近使用的 10 个目录（桌面端下拉框、WebUI 输入框下拉候选），任务启动后自动更新。
- **任务状态：** 两端展示同一任务的逐条结果，可在每条任务之间暂停和继续；同一时刻只能运行一个批量任务。

链接输入会提示无效行和重复行。普通转存与检测会跳过重复链接；指定目录模式仍分别处理。批量输入上限为 1000 条。若遇到 Cookie 失效、验证码或网盘访问限制，请在界面重新登录并稍后重试。

## 开发检查

```powershell
python -m pytest -q src/test.py src/test_service.py
python -m compileall -q BaiduPanFilesTransfers.py src
```

## 开源许可

沿用上游项目的 [GPL-3.0 许可](LICENSE)与署名。原项目更新记录和旧版使用说明请见[上游仓库](https://github.com/hxz393/BaiduPanFilesTransfers)。
