# Hello Declarative Plugin

这是 Link Batch Plugin Board V1.7 的示例插件包。

## 导入方式

1. 在插件管理器打开「插件包管理」。
2. 点击「导入 ZIP 插件包」。
3. 选择 `hello-declarative-plugin.zip`。
4. 检查清单、能力和兼容性。
5. 点击「安装插件包」。
6. 返回插件板，打开 Hello Declarative Plugin。

## 包结构

- `plugin.json`：插件元数据、能力声明和声明式 UI。
- `README.md`：说明文档。

本包不包含可执行 JavaScript、HTML、远程脚本或任意代码。动作只能调用宿主程序提供的白名单 API。
