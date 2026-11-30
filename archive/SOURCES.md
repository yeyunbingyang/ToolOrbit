# skills 存档溯源

记录每个存档技能从哪来、什么时候导入、与源是否一致。目录名与 `archive/skills/<来源域>/` 下的实际目录对应。

导入日期：2026-11-29（统一从 ComfyUI 工具目录与分享包整理）。

## comfyui/h3-image-prompting

- 名称：H3-Image图像提示词
- 来源工具：ComfyUI 官方 MiniMax H3 Image 文生图 / 图像编辑模板
- 原始路径：`F:\soft\ComfyUI\tools\💚【MinimaxH3-image】\H3-Image图像提示词\`
- 形态：目录（已含 `SKILL.md`、`references/`、`使用说明.txt`）
- 与源的差异：仅在 `SKILL.md` 顶部补充 `source_tool`、`source_folder` 两个字段，正文一致
- 规模：6 文件，86,131 字节，`SKILL.md` 178 行
- `SKILL.md` MD5：`754e3f92281434693c8514695ffc54ec`

## comfyui/h3-video-character-swap

- 名称：H3-人物替换提示词
- 来源工具：ComfyUI MiniMax H3 人物替换（swap1.5）工作流
- 原始路径：`F:\soft\ComfyUI\tools\小黑-角色替换【swap1.5】系列\H3-人物替换提示词swap1.5_分享版\`
- 形态：单文件技能（仅 `SKILL.md`，正文含路由表、模式问答卡与 REF 六段模板）
- 与源的差异：无，`SKILL.md` 与源完全一致
- 规模：1 文件，115,775 字节，1,253 行
- `SKILL.md` MD5：`378ebd7d0403acf66d6cfb9d943eba9a`

## comfyui/h3-ltx25-prompt-refinement

- 名称：h3转ltx25精修提示词
- 来源工具：ComfyUI MiniMax H3 + LTX 2.5 二采精修工作流
- 原始路径：`F:\soft\ComfyUI\tools\小黑【H3转LTX2.5二采】多参\h3转ltx25精修提示词临时skill.zip`
- 形态：分享压缩包，导入时已解包为目录
- 与源的差异：以分享包内容为准，未改写正文
- 规模：6 文件，53,435 字节，`SKILL.md` 304 行
- 目录内另有 `h3转ltx25精修提示词/references/` 案例与 `scripts/check_ltx_prompt.py` 校验脚本
- `SKILL.md` MD5：`7a577982ff6ac119358d6773c19a0f5f`

## comfyui/qwen-image-prompt

- 名称：qwen-image-prompt
- 来源工具：ComfyUI Qwen-Image / Qwen-Image-2.1 图像生成与编辑工作流
- 原始路径：`F:\soft\ComfyUI\tools\小黑-万能替换【涟漪Ripple】系列\Qwen提示词skill\千问Qwen-Image提示词_Skill分享版.zip`
- 形态：分享压缩包，导入时已解包为目录，含 `安装说明-先读我.md` 与 `快速上手-3个可复制示例.md`
- 与源的差异：以分享包内容为准，未改写正文
- 规模：5 文件，43,128 字节，`SKILL.md` 189 行
- `SKILL.md` MD5：`25e2e89b83a228e361188f3fda971d1c`

## 核对方式

```powershell
# 单目录一致性
Get-FileHash "X:\ToolOrbit\archive\skills\comfyui\<技能目录>\SKILL.md" -Algorithm MD5
```

源目录只读留存，不在源内改动。恢复或升级时从源重新导出，再更新本文件与 `README.md` 的索引。
