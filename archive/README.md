# skills 存档

从外部工具整理来的技能留档，按来源域分组保存。存档不等于启用：这里的目录不参与技能加载、不属于项目技能，也不参与前端和 Rust 构建。

## 与项目技能的边界

| 位置 | 用途 | 是否启用 |
| --- | --- | --- |
| `.agents/skills/` | 项目内技能，随仓库维护，直接作用于当前项目 | 是 |
| `archive/skills/` | 外部来源的技能存档，只做版本留档和溯源 | 否 |
| `~/.workbuddy/skills/` | 用户级技能，跨项目可用 | 是 |

判断标准：技能内容服务于 ToolOrbit 本体的开发、目录规范或插件接入 → 放 `.agents/skills/`；技能来自 ComfyUI、写作模板等外部工作流，只是需要留存和按需取用 → 放 `archive/skills/`。

## 目录结构

```
archive/
├─ README.md          本文件：边界、结构、索引、启用方式
├─ SOURCES.md         溯源：来源工具、原始路径、导出时间、规模与校验
└─ skills/
   └─ <来源域>/       按技能出处分组，后续可加 dev/、writing/
      └─ <技能目录>/  目录名沿用技能的英文标识，内含 SKILL.md 与 references/
```

已归档来源域：`comfyui/`（ComfyUI 提示词工作流）。

## 索引

| 存档目录 | 名称 | 用途 | 文件 | 体积 |
| --- | --- | --- | --- | --- |
| `comfyui/h3-image-prompting` | H3-Image图像提示词 | MiniMax H3 Image 文生图与参考图编辑的英文长 caption | 6 | 84 KB |
| `comfyui/qwen-image-prompt` | qwen-image-prompt | 千问 Qwen-Image / 2.1 文生图与编辑提示词规范 | 5 | 42 KB |
| `comfyui/h3-video-character-swap` | H3-人物替换提示词 | H3 换人工作流 REF 六段式提示词，含长视频分段拼接 | 1 | 113 KB |
| `comfyui/h3-ltx25-prompt-refinement` | h3转ltx25精修提示词 | 把 H3 提示词换轨成 LTX-2.5 二采精修段提示词 | 6 | 52 KB |

各技能的触发词、模式分支和引用依赖以目录内的 `SKILL.md` 为准，本表只做定位。

## 启用方式

需要临时使用时，复制到启用的技能目录，用完删除，避免存档与在用版本分叉：

```powershell
# 用户级，跨项目可用
Copy-Item "X:\ToolOrbit\archive\skills\comfyui\h3-image-prompting" "$HOME\.workbuddy\skills\" -Recurse

# 项目级，仅当前项目
Copy-Item "X:\ToolOrbit\archive\skills\comfyui\h3-image-prompting" "X:\ToolOrbit\.agents\skills\" -Recurse
```

长期高频使用且要跟进修改时，改为在 `~/.workbuddy/skills/` 维护在用版本，存档目录保留导入时的原样，不再同步。

## 新增存档

1. 在 `archive/skills/<来源域>/` 新建技能目录，放入 `SKILL.md` 及 `references/`、`scripts/`。
2. 保留 `SKILL.md` 顶部的 `source_tool`、`source_folder` 等来源字段；缺少时补上。
3. 在 `SOURCES.md` 登记来源工具、原始路径、导出日期、文件数和 `SKILL.md` 的 MD5。
4. 在本文件索引表加一行。
5. 存档内容按导入时的原样保留，不在存档目录内继续改写正文；修订走源工具或启用目录，再重新导出覆盖。
