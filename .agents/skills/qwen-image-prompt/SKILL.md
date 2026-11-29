---
source_tool: ComfyUI Qwen-Image / Qwen-Image-2.1 图像生成与编辑提示词工作流
source_folder: F:\soft\ComfyUI\tools\小黑-万能替换【涟漪Ripple】系列
---
name: qwen-image-prompt
description: 编写千问 Qwen-Image（含 Qwen-Image-2.1 / 2.1-Turbo）文生图与图像编辑提示词的官方规范。当需要写或优化千问出图、改图、编辑图片、生成封面 / UI / 信息图 / 透明图提示词，或询问千问「提示词 style / 写法 / 骨架 / 怎么写得稳」时使用本 skill。覆盖版本识别、两种模式、智能改写（Prompt Extend / refine_prompt）、官方万能骨架、六大原则、2.1 编辑三段公式、PE-T2I / PE-I2I 官方改写模型与两遍法、<image1>~<image10> 多图引用、圈选 / mask 局部编辑、文字排版句式、RGBA 官方固定句式、Turbo 8 步与 CFG=1 参数边界。
agent_created: true
---
source_tool: ComfyUI Qwen-Image / Qwen-Image-2.1 图像生成与编辑提示词工作流
source_folder: F:\soft\ComfyUI\tools\小黑-万能替换【涟漪Ripple】系列
---
# 千问 Qwen-Image 提示词编写规范

## Overview

固化 Qwen-Image 官方提示词写法，用于写出稳定、可控、可复现的千问出图 / 改图提示词。所有规则来自官方示例、技术报告与官方仓库 / 模板，非个人经验。

本 skill 覆盖**初代 Qwen-Image / Qwen-Image-Edit 2509、2511**与**Qwen-Image-2.1 / 2.1-Turbo**两条线；带「【2.1】」标记的章节只适用于 2.1，别往初代上套。

资料分层：官方 README / model card / Comfy-Org 官方模板工作流便签 = 一手；官方示例库与提示词攻略 = 官方二手；社区实测 = 参考，文中均已标明，不混为一谈。

2.1 一手材料：`https://github.com/QwenLM/Qwen-Image-2.1`、ComfyUI 官方模板 `①Qwen2.1图像编辑Turbo基础.json` 内的 `Note: Usage` / `Note: PE` / `Note: Model links` 便签。

## 0. 版本识别（动笔前先看这个）

| 版本 | 定位 | 对提示词的影响 |
|---|---|---|
| 初代 Qwen-Image | 文生图为主，云上有 Prompt Extend 开关 | 走本 skill 的「万能骨架 + 六大原则」 |
| Qwen-Image-Edit 2509 / 2511 | 上一代**独立**编辑模型 | 独立写法与专属 LoRA |
| **Qwen-Image-2.1** | 统一 T2I + 编辑；7B 单流 DiT（32 层）+ Qwen3-VL 8B 条件编码 + 64 通道 RGBA VAE；原生 2K、最多 10 张参考图、原生透明 | 编辑必须走「指令式三段公式」；用 `<imageN>` 指代输入图 |
| **Qwen-Image-2.1-Turbo** | 同架构，8 步蒸馏 | 提示词写法相同；8 步是内建采样 schedule，不是提示词 |

⛔ **2.1 是新架构，2511 / 2509 的编辑 LoRA 不通用**；别把上一代的 LoRA 和写法一起搬过来。

⛔ 2.1 的 `cfg=1` 时 `negative_prompt` 不生效（ComfyUI 官方模板便签原文），想删东西要写正向改写指令，不要堆负向词。

## 写前必做：两个核心决策

提示词动笔前，必须先定两件事，选错会显著劣化结果。

### 决策 1：先定模式（文生图 vs 图像编辑）

| 模式 | 输入图 | 提示词职责 |
|---|---|---|
| 文生图 T2I | 0 张 | 从零描述一张完整画面 |
| 图像编辑 | 初代 1–10 张 / **【2.1】最多 10 张** | 在给定素材上做指定改动；按上传顺序引用具体输入图 |

两者提示词组织方式完全不同。判断写法的第一步永远是确认自己处在哪种模式。

**【2.1】补充三条**：

- ComfyUI 官方模板用 `<image1>` … `<image10>` 指代输入图，**`image_1` 是被编辑的目标图**，其余只是参考素材；Diffusers 侧以 `image=[...]` 列表传入。
- 官方说明支持**圈选（circles）、涂抹标注（painted annotations）、独立 mask** 指定局部编辑区域；提示词里仍要写清「改哪个区域 + 保留什么」。
- 编辑会保留输入图形状：要照片变插画风，得到的是「带插画质感的原照片」，不是一张全新画。

### 决策 2：定智能改写（Prompt Extend / refine_prompt）开关 —— 关键分水岭

智能改写在初代默认开启，模型会自动扩写提示词。官方案例的分野：

- **关闭改写**（精选文生图、图像编辑类）：提示词极详尽、逐元素逐字锁定。关改写时必须替模型把所有画面信息说尽。
- **开启改写**（中文 / 英文文生图类）：只给核心大纲、要素清单或故事脉络，把细节扩写交给模型。

核心原则：**关改写 = 说尽所有画面信息；开改写 = 给足主题 / 风格 / 结构 / 关键约束的骨架。** 开着改写写超长锁定文案，或关着改写只丢一句话，都会显著劣化结果。

| 版本 / 入口 | 开关名 | 官方默认 |
|---|---|---|
| 初代云上 / 官方示例库 | Prompt Extend（智能改写） | 默认开；「精选文生图」「图像编辑」类官方案例**关** |
| 【2.1】官方 Diffusers | PE-T2I / PE-I2I 改写模型 | 短提示词**建议先扩写** |
| 【2.1】ComfyUI 官方模板 | `refine_prompt` | **默认 off**（原样透传，快，但提示词必须自己写全） |

⚠️ 别把「文生图就开、编辑就关」当粗粒度规则——官方「精选文生图」同样关闭改写。判据是「需逐字锁定」还是「允许扩写」。

## 万能骨架（官方模板）

```
[主体] + [环境/背景] + [构图/镜头] + [风格/质感] + [光线/色调] + [空间/关系] + [需生成文字]
```

示例：一只黑色猫咪，坐在木质桌上，中景拍摄，写实摄影风格，午后柔光，猫在左下角，"Good Day" 文字写在右上角，手写体、浅绿色。

Qwen 读句子不读关键词堆砌。给精确字符串 + 位置，它就渲染；给逗号形容词堆，就出 generic 图 + 乱码文字。

**【2.1】官方口径**：官方 README 原文「For best results, we recommend using the official prompt rewriting models to expand short prompts into detailed, high-quality descriptions」；官方范例（化学海报、游艇编辑）都是**长篇、完整英文句子、逐元素锁定**——主体结构、颜色、机位、光照、反光、构图边界一项不落。短句交给 PE 扩写，别自己硬凑关键词。

## 六大原则（官方）

1. **抓重点**：主体 + 背景 + 细节，不跑题。
2. **补特征**：人写清姿态表情，物写清材质颜色。
3. **写文字**：画面内文字用引号标明，并写清位置和字体。
4. **定风格**：纪实 / 国风 / 童趣等，风格统一更稳定。
5. **理空间**：左上右下、前后层级要讲明。
6. **正向写**：别说「不要」，直接说要什么；画面里没有的别写（去赘余）。

## 否定转正正向（小技巧）

- 「不要复杂背景」→「纯色背景」
- 「不要太暗」→「整体偏明亮」
- 「不要拥挤」→「留白充足」

**【2.1】例外**：编辑模式必须显式写「保留项」（`Keep the face, pose and clothing unchanged` / `Keep everything else identical`），这是锁身份与构图的**指令**，不算否定词。另外 ComfyUI 官方模板便签写明 `negative_prompt: unused while cfg is 1`——cfg=1 时负向提示词无效，删物体只能靠正向改写指令。

## 2.1 图像编辑：三段公式【2.1 最容易写错】

编辑写**指令**，不写**画面描述**。「a stormy sunset」在编辑模式会让整图漂移；「Replace the sky with a stormy sunset while keeping the building edges and camera perspective」才给得出可验收的目标。

```
① 锁定不变项  →  ② 改动动作 + 目标状态  →  ③ 融合细节 + 构图边界
```

可直接抄的骨架：

```
Change / Replace / Remove [具体元素]. [新外观：材质、颜色、比例、透视].
Keep [身份、姿态、服装、机位、地平线、背景] unchanged.
Match [阴影 / 反光 / 材质 / 光线] to the existing scene.
Do not crop [主体] / keep the entire [主体] inside the frame.
```

官方 yacht 编辑范例就是这套：先按输入草图逐项复述船体结构（长低船体、前桅、四窗甲板室、黄烟囱、五/九个舷窗…）→ 指定配色（黑船体 / 白上层 / 黄烟囱）→ 环境（侧视、水线机位、平静深蓝海、低地平线、散云）→ 光照融合（左前阳光、水面反光路径、水线接触阴影）→ 构图边界（整船入画、前景留水、上方留天）。**抄它的具体度，不是抄它的题材**。全文见 references。

多图写法：`Place the subject in <image1> into the scene of <image2>. Keep the identity from <image1> unchanged.`；每张参考图都要说清角色（`use <image2> for the fabric pattern`），别只挂一堆图不写用途。

局部编辑：用圈选 / 涂抹 / mask 指定区域后，提示词照旧写「改什么 + 保留什么」，不要假设模型自己看图就懂。

## 官方提示词改写模型 PE-T2I / PE-I2I 与两遍法【2.1】

- 两个 **Qwen3.5-VL 9B 微调** checkpoint：`Qwen/Qwen-Image-2.1-PE-T2I`（文生图）、`Qwen/Qwen-Image-2.1-PE-I2I`（编辑）；统一代码在官方 repo 的 `prompt_rewrite/`，用 `--task t2i` / `--task edit` 自动切模式。
- 输入 JSONL：`{"id":"abc123","prompt":"make the sky sunset","input_images":["images/photo.png"]}`
- 输出 JSON 三字段：`rewritten_prompt`（扩写后的英文提示词）、`wh_ratio`（模型选的新画幅，如 `"16:9"`）、`ratio_follow`（继承某张输入图比例，如 `"<image1>"`）。**后两者互斥，同一时刻只有一个带值**；编辑任务通常给 `ratio_follow`。
- **两遍法（官方推荐）**：① 写最短准确请求 → ② 交给对应 PE 扩写 → ③ 人工删掉它**编造**的物体 / 颜色 / 风格，补回产品形状、指定文字、留白等硬约束 → ④ 送进生成或编辑管线。改写是助手不是权威，**长 ≠ 好**。
- **ComfyUI 官方模板对应开关**（`Note: PE` 原文）：`refine_prompt` on = 改写后送编辑模型（提示词更饱满、效果通常更好，但慢）/ off = 原样透传（模板默认）；`thinking` **必须跟 enhancer 一起开**（checkpoint 带 reasoning block，不开会掉质量）；`max_length` 模板压到 4096、官方 24000；采样沿用官方值 `temperature 1.0 / top_p 0.95 / top_k 20 / min_p 0 / presence_penalty 0 / repetition_penalty 1.0`。enhancer 权重与 system prompt 在 subgraph 内部。
- 完整命令、JSON 范例、vLLM / Transformers 用法见 `references/官方范例与参数详解.md`。

## 不能写进提示词的东西【2.1】

- Turbo 的 **8 步是权重里保存的采样 schedule**，Diffusers / ComfyUI 自动加载；`num_inference_steps` 单独设置**不能覆盖**它。写「use 8 steps」进提示词无效。
- `8k` / `ultra detailed` / `high resolution` 这类是风格词不是参数，写了不会提高分辨率。
- steps、CFG、resolution、seed、sampler、宽高比全是**参数**，不是文案。官方 Turbo 默认 CFG=1，原版默认 40 steps / 2048×2048。
- 别在 Turbo 上再叠加速 / Lightning LoRA（社区实测：出皮革皮肤与颗粒感）。

## 特殊输出固定句式

### 透明图（RGBA / alpha）—— 【2.1】官方英文原句（权威）

必须原样套用官方模板，只替换 `<your description>`：

```
This is an RGBA image with transparency. <your description>. The image has alpha channel and the background is transparent.
```

官方示例：`This is an RGBA image with transparency. A cute cartoon dragon sticker. The image has alpha channel and the background is transparent.`

**输出必须存 PNG**（模型端到端生成 RGBA），存 JPG 等于把 alpha 通道扔掉；ComfyUI 侧用能保 alpha 的保存节点。

### 中文框架句（初代攻略版）

- 开头：「这是一张带有透明度的 RGBA 图像……」
- 结尾：「该图像具有 alpha 通道，背景是透明的。」

2.1 以英文原句为准；中文句只用于初代 / 云上 Qwen-Image 界面场景。

## 常用参数

| 范围 | 值 |
|---|---|
| 初代尺寸 | 宽 / 高均 256–2688，步进 8；手机 UI 2K 竖屏 1536×2688（9:16） |
| 【2.1】原版官方默认 | `num_inference_steps=40`、`2048×2048` 原生 2K |
| 【2.1】官方 7 档 2K 尺寸 | 1:1 2048×2048 / 4:3 2400×1792 / 3:4 1792×2400 / 3:2 2528×1696 / 2:3 1696×2528 / 16:9 2752×1536 / 9:16 1536×2752 |
| 【2.1-Turbo】 | 8 步内建 schedule、默认 CFG=1、`use_kv_cache=True`（prefix KV cache 对多参考图编辑提速明显） |
| 【2.1】ComfyUI 官方模板 | `resolution` 是**总像素预算**（不是宽或高），官方默认 1024、上限 2048；模板起点 `0` = 不缩放（只取整到 32 倍数），输出跟随 `image_1`；`custom_size` 开时要选接近 `image_1` 的尺寸，否则编辑会漂移；`cfg` 保持 1（仅当启用负向提示词才提高）；模板 steps 起点 25，官方 pipeline 约 40–50 + euler；`negative_prompt` 在 cfg=1 时 unused |

分辨率、改写开关、多图引用顺序等细则见 `references/官方范例与参数详解.md`。

## Resources

- `references/官方范例与参数详解.md` —— 官方 canonical demo 原文、2.1 官方 yacht / RGBA / 多图范例原文、PE 改写命令与 JSON 输入输出、封面 / UI / 信息图 / 商品 / 人像编辑完整范例、五槽结构拆解、分辨率与改写开关细则、ComfyUI 官方模板落地要点。写复杂提示词或需要完整范例时读取。

## 交付前自检清单

- [ ] 版本已确认（初代 / 2.1 / 2.1-Turbo）？2.1 别套上一代 LoRA 与写法
- [ ] 模式已确认（文生图 / 图像编辑）？
- [ ] 智能改写开关与写法匹配（关=逐字锁定 / 开=只给骨架；ComfyUI 看 `refine_prompt`，开着要同开 `thinking`）？
- [ ] 【2.1 编辑】是「指令」不是「画面描述」，三段公式齐全（保留项 / 改动 / 融合+构图边界）？
- [ ] 【2.1 多图】`<image1>`…`<image10>` 指代清楚，`image_1` 是编辑目标，每张参考图都写了用途？
- [ ] 万能骨架七段齐全（主体 / 背景 / 构图 / 风格 / 光线 / 空间 / 文字）？
- [ ] 画面内文字都有引号 + 位置 + 字体？
- [ ] 无否定词、无赘余描述？（编辑模式的「保留项」不算否定词）
- [ ] 没把 8 steps / 8k / CFG / 分辨率写进提示词？
- [ ] 透明图已套官方英文 RGBA 句式 + 输出 PNG？
