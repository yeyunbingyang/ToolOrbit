# ToolOrbit 浏览器扩展

ToolOrbit 的独立 Chrome Manifest V3 浏览器扩展。它把浏览器自动化、可视化工作流、网页元素交互、链接批量处理和站点集成统一到一个侧栏入口。

## 目录结构

```text
ToolOrbitBrowserExtension/
├── README.md
├── extension/       # Chrome 加载目录（manifest.json 位于此处）
├── docs/            # 使用手册、接入说明、设计规范与 QA 清单
└── scripts/         # 扩展验证与构建辅助脚本
```

## V1.9.1 正式构建

- main 当前版本：**V1.9.1**（Chrome Manifest V3，最低 Chrome 116）。
- 源码基线：main · f91acdd4afe8ba2ed3bc2ac1a6523ba652389b4b。
- [GitHub Actions 构建记录](https://github.com/yeyunbingyang/ToolOrbit/actions/workflows/browser-extension-qa.yml)。
- [GitHub Releases 下载页](https://github.com/yeyunbingyang/ToolOrbit/releases)；正式发布完成后，下载 Release Assets 中的 ZIP。
- [V1.9.1 发布说明](./docs/发布说明-V1.9.1.md)。

从 GitHub Actions 下载构建产物时，先解压 Artifact 外层 ZIP，取得其中的扩展 ZIP，再解压扩展 ZIP，选择直接包含 manifest.json 的目录加载。正式 Release Asset 是单层扩展 ZIP。

## 安装与更新

1. 打开 Chrome 的 `chrome://extensions`。
2. 开启「开发者模式」。
3. 点击「加载已解压的扩展程序」。
4. 选择本目录下的 `extension/`。

已有开发加载实例迁移到新目录时，在扩展管理页重新选择 `extension/` 并点击重新加载。Manifest 中固定的扩展密钥保持不变，扩展 ID 不变；不要先卸载旧扩展。

## 文档

- [使用手册](./docs/使用手册.md)
- [V1.9.1 发布说明](./docs/发布说明-V1.9.1.md)
- [子插件接入手册](./docs/子插件接入手册.md)
- [Ice Blue 界面设计规范](./docs/UI-DESIGN-ICE-BLUE.md)
- [历史 HUXLEY 界面规范](./docs/UI-DESIGN-HUXLEY.md)
- [Chrome 回归测试清单](./docs/CHROME-QA-CHECKLIST.md)
- [扩展源码说明](./extension/README.md)
- [版本变更](./extension/CHANGELOG.md)

## 验证

在仓库根目录执行：

```bash
node browser-plugins/ToolOrbitBrowserExtension/scripts/validate-extension.mjs
```

GitHub Actions 还会执行 JavaScript 语法检查、四组现有功能冒烟测试，并生成可加载的扩展 ZIP。

## 安全边界

- 使用 Chrome Manifest V3。
- 保持现有扩展 ID、插件 ID、权限清单、消息协议和本地数据结构。
- 站点权限仍由用户主动授权。
- 第三方插件包仍限于声明式 JSON，不引入远程脚本或动态执行。
