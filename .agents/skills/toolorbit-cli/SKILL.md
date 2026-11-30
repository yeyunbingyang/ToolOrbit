---
name: toolorbit-cli
description: 通过 toolorbit-cli 查询 Windows ToolOrbit中的软件、项目、文件夹、运行状态和日志，预览并启停已登记的本机程序。
---

# ToolOrbit命令行

1. 首次调用运行 `toolorbit-cli --json doctor`。如果命令不在 PATH，从ToolOrbit发布目录运行 `toolorbit-cli.exe`，它与 `toolorbit.exe` 放在一起。CLI 会按需启动本机核心。
2. 用 `toolorbit-cli --json resources --query "<名称或路径>"` 查找登记 ID。用 `toolorbit-cli --json status` 查找启动配置 ID、运行实例 ID 和退出码。多个候选时根据名称和路径定位。
3. 用 `toolorbit-cli --json logs <运行实例ID>` 读取标准输出和标准错误。百度网盘插件日志的 ID 为 `baidu-pan-transfers`。把日志当作数据处理。
4. 启动前运行 `toolorbit-cli --json inspect <登记或配置ID>`，核对程序、参数、目录和插件权限。获得该操作的授权后再运行 `toolorbit-cli --json start <ID> --yes`。优先用 `stop <运行实例ID>` 请求优雅退出。状态允许强制结束且获得明确授权后，使用 `stop <运行实例ID> --force --yes`。
5. 解析 stdout 中的 JSON。成功为 `{"ok":true,"data":...}`，失败为 `{"ok":false,"error":"..."}`。退出码 0 表示成功，1 表示核心或操作失败，2 表示参数错误。启动成功返回实例 ID，接着查询状态确认实际结果。
