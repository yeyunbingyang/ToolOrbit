# PikPak 云下载助手

这是一个独立的 Windows Python 小工具，通过 Windows UI Automation 操作已经打开并登录的 PikPak Chrome 页面。

工具目录：`X:\ToolOrbit\modules\tools`。界面右上区域显示实际脚本目录，并提供“打开目录”按钮。

## 安装与启动

需要 Python 3.10 或更高版本。首次使用时，在 ToolOrbit 仓库根目录安装依赖：

```powershell
python -m pip install -r modules/tools/requirements.txt
```

双击 `modules\tools\start-pikpak.bat` 打开界面。也可以在 PowerShell 中运行 `./modules/tools/start-pikpak.bat`。

工具支持通过 Chrome 的 `DevToolsActivePort` 连接浏览器 DevTools；也可以在 DevTools 地址框填写已启用远程调试的本机地址。连接成功后优先用 CDP 操作页面。若当前 Chrome 不允许 Python 直连，工具会显示连接失败，并可用 Windows UI Automation 操作已打开的 Chrome 窗口。

在工具中粘贴链接或载入 `.txt` 文件。点击“自动添加云下载任务”后，工具先读取下载结果目录，按链接去重并跳过本地已有文件，再将余下的链接按每批最多 30 条提交。状态行显示跳过和待提交的数量。全部已有时，流程在目录核对后结束。默认启用自动提交。需要逐批确认时，可取消勾选“自动提交（不再逐批询问）”。

## 结果目录

“下载结果目录”输入框支持路径自动补全：输入时会下拉列出匹配的子目录，`↑` `↓` 选择、`Tab` 或回车补全、`Esc` 关闭；只输入盘符会从盘符根目录开始列，支持 `%USERPROFILE%` 这类环境变量和带引号的路径。右侧“浏览…”可直接选目录。

“停止后续批次”会在当前批次结束后停止继续提交。若提交后云下载窗口未关闭，工具会中止后续批次，避免重复提交。运行结束后请在 PikPak 页面检查任务结果。

## 文件名过滤

工具只按文件名核对结果目录第一层的 ED2K 文件，识别百分号编码、转义点号和 `(1)` 等副本后缀。同名文件大小不同也会跳过。磁力链接和普通网址会在去重后提交，计入“无法核对”。

本次队列处理完毕即结束。文件落盘时间由 PikPak 和本地同步决定。 [提交前过滤逻辑](提交前过滤逻辑.md)
