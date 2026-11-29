---
name: H3-人物替换提示词
description: 为 MiniMax H3 人物替换（换人）工作流撰写 REF 六段式提示词。触发：把视频里的人换成参考图里的人、Video1 源视频 + Picture1 参考图换人、角色替换/换脸/identity swap/ref2va 换人、源视频保留环境只换人物。核心铁律：人物画风/体型跟随 <Picture 1>、环境画风跟随 <Video 1>；画风或体型与源视频不一致时必须显式点名（如 Pixar 3D 渲染 / slim build），否则人物会被源视频带跑；参考图可能是上半身/正面前身等非三视图，只写图中实际可见维度、绝不编造未可见特征；人物描述范围不得超出参考视频实际可见部分（视频只露上半身就不写/不强制下装与腿，否则模型为补全身体会消除遮挡物破坏场景）；需用户补充参考视频取景描述（人物露出多少、有无遮挡）；拿到参考图先出「五维人物卡」（画风/体型/脸/发/衣 + 视频取景）再填 REF 六段；支持一次采样(一采)与二次采样(二采)分支——二采只需截取 <Subject 1> 人物形象主体描述，不再给全套六段。🔴 路由导航（见 §0）：长视频/分段/拼接/循环跑N段/上一段末帧作下一段首帧 → 走 §7「单人长视频拼接（无声版）」分段写法；🔴 启动铁律（见 §0.5）：触发后第一动作 = 弹模式问答卡（A 长视频分段拼接 / B 批量文件夹模式 / C 单人文本框，三选一），用户没答模式前禁止动笔、禁止默认出稿；首帧图是 MiniMaxH3AddGuide 的 latent 级锚定（minimax_keyframes），提示词里**不写** <Picture 2>/<Picture 3> 标签（那是悬空引用），只在第2段起的 detailed_description 加 [Continuation] 延续声明；跨段画风/体型/脸/发/衣/环境/光线/机位必须逐字一致，只改 [Shot 1] 动作描述（铁律⑪，防接缝闪）。参照优先级：先官方 comfy_extras 源码，再 KJNodes，不参考未知第三方。
agent_created: true
---

# H3 人物替换（换人）工作流提示词

## 0. 路由导航（动笔前先在这张表选分支，别直接套 §4）

| 你要做的事 | 走哪套写法 | 关键差异 |
|---|---|---|
| 单段换人 · 一采 | §4 完整 REF 六段（英文版） | 默认形态 |
| 单段换人 · 二采 | §4 二采精简版（只截 `<Subject 1>` 那行）；**B 写法则走 §0.6「B·二采扩展句」** | 另附一采全套，两份一起给 |
| 🔴 **单人长视频拼接（无声版）** | **§7 分段版** | `<Video 1>` 语义变了；第 2 段起加延续声明；**首帧图不写标签** |

> **判据**：只要用户说「长视频 / 分段 / 拼接 / 循环跑 N 段 / 上一段末帧当下一段首帧」→ 一律走 §7。
> **「无声版」** = 不生成新声音、成片沿用源视频音轨（铁律⑥），声音两段**永远**填 `N/A`。
> ⚠️ 即便工作流第 1 段给 `MiniMaxH3AddGuide` 接了音频做锚点，那也只是「让画面去匹配原声」，**不产生新声音**，提示词声音段照样 `N/A`，别被带偏。

## 0.5 🔴 启动铁律：先问模式，后动笔（2026-10-22 用户定）

**触发本 skill 后的第一个动作 = 弹「模式问答卡」，不是动笔、不是默认出稿。**

第一张卡固定三选一（选项式提问，纪律见 §1.3：一次只弹一张卡、严禁让用户打字）：

| 选项 | 模式 | 走哪套写法 |
|---|---|---|
| A | **长视频分段拼接**（切成 N 段循环跑，上段尾帧作下段首帧，最后拼接） | §7 分段版 |
| B | **批量单人单段**（N 张参考图 × 各换一次，XH-图片列表 + XH-提示词表 循环） | §4 + §5 文件夹模式文件名铁律 |
| C | **单个人单段**（文本框手动复制粘贴） | §4 |

铁律：

1. ⛔ **用户没答模式之前，禁止动笔、禁止按默认值出稿**。模式猜错 = 交付形态全盘错：A 漏 `[Continuation]` = 接缝闪帧；B 漏数字前缀 = 参考图/提示词三端错位；C 给了文件夹使用说明 = 鸡同鸭讲。
2. ⚠️ 模式**是唯一不给默认值的必问项**（§1.1 其余项用户不选才按保守默认处理）。
3. 用户答完模式后，再按 §1.1 问剩余项（取景 / 采样轮次等）。
4. 用户自述已含模式线索（如「长视频分段」「循环跑 N 段」「上一段末帧作下一段首帧」）→ 先复述确认「是 A 长视频分段拼接，对吗？」再往下走，**不许沉默假定**。
5. 🔴🔴 **段数没算出来之前，禁止交付「第 2 段起」模板**（2026-10-23 用户暴怒：「你都没问我时长，你就开始写几段几段了，你神经病啊！」）：模式 A 的完整交付顺序 = **先按 §8 拿到 T、算出段数，再给对应模板**；**N=1 时只给第 1 段模板，连「第 2 段起」都不许出现**（给了 = 误导用户以为必须分多段，纯制造混乱）。T 未落地 ⇒ 本轮只回答「段数待定，先报总帧数」，**不许先写稿、不许用「第 N 段起」这种字样占位**。

## 0.6 🔴 第二问：写法类型二选一（2026-10-23 用户定：打开 skill 就要看到这两个选项）

选完 §0.5 的模式后，**立刻**问第二张卡（一次一张，不并发）：

| 选项 | 类型 | 长什么样 | 什么时候用 |
|---|---|---|---|
| A | **小黑优化写法** | 完整 REF 六段 + 显式特征平铺 + 画风/体型/手持物锁 | 参考图与视频**画风不一致** / **体型不一致** / 有**手持物**要保 / 参考图没拍到下半身（铁律⑫）/ 需要跨段逐字一致 |
| B | **原作者精简版** | 一句话，不描述人物；**作者原文一字不改**（二采时只许按 §0.6「B·二采扩展」加锚点） | 画风一致、纯换人不改戏、用的是 LoRA 作者配套 LoRA、参考图清晰 |

**判据口诀**：**差异越大越要写，一致就精简。**（画风差 ⇒ 必须写死风格词；手持物 ⇒ 必须声明；全都一致 ⇒ 一句话搞定）

### 原作者精简版（照 `H3-Character-Swap-Relay-V2.json` 原文）

```
Replace the selected person with the reference character. Preserve source performance, scene and audio timing.
```

**作者的哲学**（工作流里 READ ME 便签原文）：
> "In **H3 prompt**, describe the replacement and the performance to preserve. `<Picture 1>` is the character; `<Video 1>` is the source performance."

⇒ **提示词只负责两件事**：
1. **换谁** —— 用 `<Picture 1>` 指代参考图，不描述外貌；
2. **保留什么** —— 源视频的表演（动作/节奏）、场景、音频时序。

人物长相、画风、服装**全部交给参考图 + LoRA**，一个字都不写。这样指令不被稀释，模型注意力全在"跟随源视频"上。

**作者 V2 的配套默认值**（用精简版时建议一起对齐）：
两个 LoRA 各 1.0（`h3_character_swap_v1.5` + Turbo 8 步）／8 步／`er_sde` + `normal` 调度／**CFG 1**／窗口 124 帧、history 18／成片沿用**源视频音轨**／从一条**短连续镜头**开始。

### 🔴 v1.5 LoRA 实测增益：口型 / 表情跟随（2026-10-23 用户实跑反馈）

**现象**：换 `h3_character_swap_v1.5` 后，**动漫参考人物的嘴巴能跟着真人源视频的张合一起动**；旧版 LoRA 几乎不复刻 facial performance——脸被参考图**焊死**成静态资产，嘴巴不动。
**技术解释**：旧版基本只学到 identity swap（换脸）；1.5 多学了 **facial performance 保留**（把真人面部微表情 + 口型映射成参考图风格的表现），这是换人 LoRA 训练目标里更难的那一半 ⇒ 实质进步，不是小改。

**归因（用户猜是 LoRA，大概率对，但要排混杂）**：用户同期**换过 ckpt** ⇒ 效果可能是 LoRA + ckpt + 采样器变化的合力。混杂因素按可能性排：① **ckpt 更换（最大混杂源）**；② 二采 denoise 偏高（会重新解释、抹掉口型细节）；③ 采样器 / 步数（影响最小）。
**A/B 验证法（一分钟）**：固定其他一切（同 ckpt、同参数、同一条视频），**只把 LoRA 换回旧版**跑一遍。旧版不动嘴、1.5 动嘴 ⇒ LoRA 实锤；两个都动 ⇒ 功劳在 ckpt。

**对提示词的含义（A / B 都适用）**：
- 用 **v1.5** ⇒ **无需为口型加任何额外提示词**，它自己会跟；
- 换回**旧版 LoRA** ⇒ 它没这个能力，A 写法必须在 `detailed_description` 的 `[Shot 1]` 显式写口型跟随，例如 `her mouth moves in sync with the original person's speech in <Video 1>`；B 写法下旧版 LoRA 无解（零描述）⇒ 直接建议用户换回 1.5。
- ⚠️ 口型跟随 ≠ 道具保留，两件事分开处理（手持物照 §1.1 第 5 项问、照铁律⑬ 点名）。


### 🔴 B 选项铁律：作者原文一字不改（2026-10-23 用户定）

「原作者精简版」的交付物 = **作者原文，一字不改**。实证：作者仓库 `example_workflows/toolkit/H3-Character-Swap.json` 与用户桌面 `H3-Character-Swap-Relay-V2.json` 两处提示词逐字相同（一句话打天下），作者没有第二套换人模板。我方对 B 的许可改动目前共**两处**（均已登记，判据见下）：①「B·二采扩展」（作者没有二采提示词）；②「B·长视频拼接模式」（作者没有多段换人写法）。其余增删（加描述、加风格词、拆段重写人物）全部禁止——那就已经是 A 写法，请改走 A。

### 🔴 B 的扩展判据（2026-10-23 用户定：作者没有的我们就扩）

**总思路**：**作者有的照抄，作者没有的我们补。** 已登记两处：①「B·二采扩展」（作者没有二采提示词）；②「B·长视频拼接模式」（作者没有多段换人写法）。遇到第三种「作者没有 X」时，按下面三条判，**不许现场即兴加**。

**判据一：只补结构，不补描述。**
扩的只能是**采样 / 拼接结构件**——接缝行、身份保持行、轮次切换、`<Picture 1>` 标签锚定、段模板数量。
凡涉及人物长相 / 画风 / 体型 / 服饰的任何一个字，都不许出现在扩展里——那是 A 的事。

**判据二（硬检验）：把扩展行整段删掉，剩下那句还得是作者原句的哲学。**
删掉后 B 仍成立 ⇒ 扩得对；删掉后剩下的话**不补描述就用不了** ⇒ 扩错了，说明这个需求本来就不该走 B，请改走 A。

**判据三：作者写了的一个字不许动，作者没写的才扩。**
`Replace the selected person with the reference character. Preserve source performance, scene and audio timing.` 这半句是作者财产，锁死；扩的部分一律**另起一行或另起一段**，不许嵌进原句中间改写它。

**登记纪律**：每新增一类扩展，必须当场补进 §0.6（新小节 + 在本节列表登记 + 同步路由表），并在交付时告知用户「这是第 N 处许可扩展」。**不登记 = 不许用**——这条是防 B 被一点点扩成 A 的唯一闸门。


### 🔴 B·二采扩展（作者没有二采写法，这是 B 内许可的我方扩展之一）

**事实（2026-10-23 仓库实证）**：作者换人系全是**单遍结构**——toolkit Character Swap 单窗口生成、Relay V2 window loop 每窗一遍出片（8 步 / `er_sde` + `normal`，history 18 只做窗口间上下文 carry，不是二采）；仓库唯一的多遍结构是 Ultimate / LTX 放大链（放大，非换人）。**作者没有二采 / 第二遍提示词写法**。

**扩展原则（用户定：「简单的就描述一个人物就行了」）**：遵守作者哲学——只写「**换谁 + 保留什么**」，**零外貌描述、零特征平铺、零风格词**（那些是 A 写法的事）。唯一必要改动：二采没有 SAM 选区语境（一采的 `the selected person` 依赖 SAM mask），所以去掉 `selected`、显式锚 `<Picture 1>`。

**B·二采扩展句（标准模板，可直接喂二采节点）**：

```
Replace the person in <Video 1> with the reference character from <Picture 1>. Preserve source performance, scene and audio timing.
```

中文对照：把 `<Video 1>` 里的人换成 `<Picture 1>` 的参考角色；源视频的表演、场景、音频时序原样保留。

- 交付形态（B + 二采，铁律⑩）：**两份一起给** —— ① 一采用作者原句（`Replace the selected person with the reference character. Preserve source performance, scene and audio timing.`）+ ② 二采用上面的扩展句。两份「换谁 / 保留什么」语义必须一致。
- 二采节点若只吃短文本 / 单行：直接喂扩展句，**不要拼六段、不要截 `<Subject 1>`**（B 没有 Subject 段可截）。
- 手持物非空（铁律⑬）时在句尾追加：`Keep any object held in the person's hands unchanged.`；空手则不加。

### 🔴 B·长视频拼接模式（模式 A × B，2026-10-23 用户实问补定）

**事实**：作者**没有多段换人写法**——换人系只有一句打天下；而作者自己那个多段工作流 `H3-Relay-FastH3-Akatz-3x10-Ultimate.json`（三段连续）用的是 **A 式完整写法**（`subject_definitions` + `continuity_rules` + `[Shot N]`，见附录 A）。
⇒ 反证：**一句话精简版从来不是作者做多段的方式**，B + 模式 A 是我方组合，处理规则如下。

**处理原则（一句话）：骨架用我方，人物句用作者原句。**
分段帧数表（§8）、段模板数量（§7.3.1：只需 2 份）、`[Continuation]` 接缝——这些是**工作流结构件**，照 §7/§8 走，不算「改作者的提示词」；
人物那一句保持作者原文一字不改，**不加 subject_definitions、不加外貌描述、不加风格词**（那是 A 的事，加了就等于改走 A）。

**B 在本模式下许可的结构行只有两类**（除此以外仍全禁）：
1. **接缝行**（仅第 2 段起）：源出作者 Akatz 的 `without a reset, recap, fade, flash, title, or establishing cut`，简化成一行。
2. **身份保持行**（每段都可加，仅一句）：只写「保持同一个人」，**零外貌词**——因为 H3 每段独立采样，一句话模板跨段必漂。

**模板（一采，第 1 段 / 第 2 段起各一份）**：

```
[第 1 段]
Replace the selected person with the reference character. Preserve source performance, scene and audio timing.

[第 2 段起]
Replace the selected person with the reference character. Preserve source performance, scene and audio timing.
[Continuation] Continue from the exact incoming frame without reset, recap, fade, flash, title, or establishing cut; keep the same person's identity, costume and position.
```

**模板（二采，第 1 段 / 第 2 段起各一份）**：

```
[第 1 段]
Replace the person in <Video 1> with the reference character from <Picture 1>. Preserve source performance, scene and audio timing.

[第 2 段起]
Replace the person in <Video 1> with the reference character from <Picture 1>. Preserve source performance, scene and audio timing.
[Continuation] Continue from the exact incoming frame without reset, recap, fade, flash, title, or establishing cut; keep the same person's identity, costume and position.
```

**一采 / 二采关系（B 专属，别跟 A 混）**：B **没有 `<Subject 1>` 段可截**，所以不存在 A 那种「一采给六段、二采截主体段」——**一采二采喂同一句**，唯一差别是二采把 `the selected person` 换成 `<Video 1>` 里的人并显式锚 `<Picture 1>`（沿用 B·二采扩展句）。铁律⑩ 的「两份一起给」在本模式下 = **一采 2 份 + 二采 2 份，共 4 份**（第 1 段 / 第 2 段起 × 一采 / 二采）。

**风险告知（必说）**：零外貌描述 + 每段独立采样 ⇒ 跨段漂移概率**明显高于 A**。接缝行 + 身份保持行只能压一部分，压不住。
⇒ 出现漂移（脸变了 / 衣服变了 / 体型变了）**直接回 A 写法**，工作流一行不用动；别在 B 上继续加描述，那就已经是 A 了。


### 作者的另一种写法在哪（2026-10-23 仓库逐字实证，答「作者有没有第二种写法」）

**角色替换系只有一种写法**：仓库 `example_workflows/toolkit/H3-Character-Swap.json` 与用户桌面 `H3-Character-Swap-Relay-V2.json` 的 `MiniMaxH3ReferenceToVideo` 提示词**逐字相同**，都只有那一句——作者在「换人」这件事上没有任何第二套模板，V1/V2/toolkit 三处一句打天下。

**完整写法在参考生成系**：`example_workflows/H3-Relay-FastH3-Akatz-3x10-Ultimate.json`（作者自研 OC，**anime 角色**：`young female cyberpunk katana fighter` + `premium live-action anime action film`，5 张参考图）用 `subject_definitions`（`<Subject 1> is … defined by <Picture 1..3>: preserve …` 特征平铺）+ `continuity_rules` + `summary` + `detailed_description`（`[Shot N]` 带时间戳）——与本 skill **A 写法（小黑优化版）结构同构**。另一套 `H3-Relay-Orbital-Storm-Spectrum16-58s.json` 是真人电影风多角色（`integrated_multimodal_description` + 对白 `<d>[English]` 标签 + `overall_soundscape` + `non_diegetic_music`）。

⚠️ **关键区别**：Akatz / Orbital 系是**参考生成（T2VA，重拍新镜头）**，不保留源视频表演；换人系那一句才是「保留源表演只换人」。两条路解决不同问题，别混。
⇒ 用户问「针对二创/动漫角色作者有没有专门写法」：换人系没有；要么接受一句的跟随式（画风跟源视频走），要么走 A 写法写死风格词。⇒ 用户问「针对二创/动漫角色作者有没有专门写法」：换人系没有；要么接受一句的跟随式（画风跟源视频走），要么走 A 写法写死风格词。若用户问的是「二采」：作者系全是单遍结构、**没有二采写法**；我方二采扩展见「B·二采扩展」节（铁律⑩）。作者完整写法的**逐字原文 + 可借鉴点提炼**见「附录 A」（A 写法同源实证，别丢）。

## 1. 用途
给「人物替换 / 换人 / 换脸 / 角色替换」类 H3 工作流（通常配合 `h3_character_swap_v1.5` LoRA、Ref2VA）写 REF 六段式提示词。
目标：**只换人，源视频的环境 / 运镜 / 背景 / 光线原样保留；人物外观与画风来自参考图。**

📌 **一采 / 二采分支（重要）**：本工作流常做「二采」（二次采样）——第一遍（一采）用完整 REF 六段提示词出初稿，第二遍（二采）只需**截取 `<Subject 1>` 的人物形象主体描述**（即 `<Picture 1>` → `<Subject 1>` 那段），不再重复 video/summary/retention/detailed。写提示词前必须先问用户「这是一采还是二采」（见 §1.1 第 4 问 + 铁律⑩）。

## 1.1 启动必问（选项式提问，铁律⑨⑩配套）

拿到参考图、动笔写 REF 六段**之前**，必须把下面几项**用「选项式提问」抛给用户——直接罗列可选项让他点选，严禁抛开放式问题让他打字**（用户 2026-10-19 明确要求）。目的：确定人物描述能写到哪（铁律⑨）+ 决定交付几份（铁律⑩）。

必须问的 5 项（每项给明确选项，让用户点；**短选项可合并成一张卡问**，但不许与 §0.5 模式卡 / §0.6 写法卡合并）：
1. **视频取景·露出范围**：全身 / 只到腰 / 只到胸 / 只露脸和肩
2. **视频取景·下半身**：被桌子·柜台等遮挡 / 画面直接裁掉 / 看得见
3. **视频取景·角度姿态**：正面 / 侧面 / 背面 ＋ 坐着 / 站着 / 走着（可合并或分题）
4. **采样轮次**：一次采样（一采）/ 二次采样（二采）（铁律⑩，决定给完整六段还是只给 `<Subject 1>` 主体描述；**选 B 写法则给「作者原句 + B·二采扩展句」两份**）
5. **🔴 手持物 / 随身道具（铁律⑬，2026-10-23 实测后升为必问——此前只在「可选追问」里，结果道具整批被重画）**：
   **两段式问法，第二段比第一段更重要**：
   - **第一段（必问，先问有没有）**：空手 / 手持某物 / 随身带物（包·武器·伞·球等）/ 不确定
   - **第二段（用户选「手持」「随身」或「不确定」时必追，问具体是什么）**：必须能**点名**——要问到「遥控器 + 薯片」这个粒度，不能只拿到「拿着东西」。
   - 🔑 **为什么必须两段**：实测（B 方向 + 二采留空）⇒ 原视频双手持「遥控器 + 薯片」，成片变成**两个空瓶子**；模型只抓到「双手持物」的**结构**、没抓到**语义**，只写 `Keep any object ... unchanged.` 救不回来——**模型不知道原物是什么，必须点名**。
   - ⚠️ **选 B 写法也必须问**：B 下道具零锚定（LoRA 只锚人、参考图只有人），漂得最狠；道具描述**不算人物描述**，写它不破 B 的戒（见「B 的扩展判据」）。
   - ⛔ **答「不确定」时不许跳过**：按「不确定」处理 = 在提示词里写「保持手中原有物件不变」，并明确告知用户「我没点名道具，可能保不住」。
**【已覆盖】调用模式（决定交付形态，2026-10-19 实战踩坑）**：⚠️ 本项已由 §0.5「启动铁律：先问模式」作为**第一张问答卡**覆盖——§0.5 问完拿到 A/B/C 后，**本项不重复问**，此处仅保留选项定义供查：
   - **A. 文件夹模式**（XH-图片列表 + XH-提示词表 节点循环批量跑 N 张）→ 参考图、一采、二采三个文件夹里的文件必须**严格同名 + 统一加数字前缀**（如 `01_二当家.jpeg` / `01_二当家_一采.txt` / `01_二当家_二采.txt`；超过 99 张用三位 `001_` 等，**位数不限**，`101_`/`112_` 同样按数值正确排序，不会 bug）。⚠️ 「纯中文名无数字前缀」才会错位（根因与规则见 §5「文件夹模式文件名铁律」），**生成前就必须提醒用户**。
   - **B. 文本框模式**（手动复制粘贴单个提示词）→ 直接给可复制的纯文本，用户自行粘贴进文本框。

可选追问（若参考图是强风格 / 体型明显，需确认源视频以免被带跑）：
6. **源视频画风**：真人实拍 / 3D CG / 动漫 / 其他（铁律①例外判定用）
7. **源视频人物体型**：与参考图一致 / 偏瘦 / 偏丰满 / 不确定（铁律⑦判定用）
8. **参考图画幅**：全身 / 半身（腰以上）/ 仅脸和肩 / 三视图·多视图（**铁律⑫ 判定用**：图比视频窄 ⇒ 必须补全下半身）

- **用户不选 / 跳过** → 对应项默认按保守值处理并在交付标注：取景默认「只露上半身、下半身被遮挡」；采样轮次默认「一采」；画风默认「参考图强风格则写死、否则跟随式」；体型默认「按参考图写 + 标注待确认」。
- 这叫「景别」问题（全景=全身 / 中景=腰以上 / 近景=胸以上 / 特写=脸），但**直接给选项让用户点，别让他背术语、别让他打字描述**。

## 1.2 🔴 画风判别（拿到参考图**第一件事**，判错后面全错）

> 2026-10-19 实战打脸：8 张图里我把两张 **写实级 CG** 判成了真人，用户当场纠正。
> 判错的直接后果 = 铁律①用错分支 ⇒ 要么写出塑料感，要么被源视频带成真人。

### 三类画风（必须落到其中一类）

| 类别 | 特征 | 提示词里的风格词 |
|---|---|---|
| **A. 真人实拍** | 有真实瑕疵 | 源视频是真人 ⇒ **纯跟随式，不写死** |
| **B. 3D CG 动画系**（国漫 / 凡人系 / 皮克斯） | 建模感明显 | `3D CG rendered character` / `Chinese 3D animation style` |
| **C. 写实级 CG**（很像真人但**不是真人**） | 皮肤细节做到真人级，但**脸过度完美** | `photorealistic 3D-rendered character` / `high-fidelity realistic CG render` |

⚠️ **C 类最容易被误判成 A**，而且它不能套 B 的词（会变塑料游戏角色），也不能纯跟随（会丢"非真人"属性）。

### 判别维度（**按可靠性从高到低**，别倒过来用）

1. 🔴🔴 **过度完美（最高优先，一票否决）**
   - 左右脸近乎**完全对称**、五官比例理想化（眼过大、鼻过直、下巴过匀）
   - 皮肤**零毛孔、零色斑、零细纹**，或呈"塑料高光 / 蜡感"
   - 眼睛过亮、高光点规则、虹膜纹理干净
   - ⇒ **只要命中这条，就直接排除真人**，哪怕皮肤和手脚做得再真。
2. **皮肤**：真人有毛孔、肤色不均、油光分布随机；渲染皮肤均匀或过度光滑。
3. **毛发**：真人有碎发、鬓角毛躁、单根粗细不一；CG 发丝成束、边缘干净、无杂毛。
4. **手脚**：真人有关节骨点、指甲边缘磨损、脚趾自然弯曲；CG 可能精致但**僵直**。
5. **布料**：真人有纤维、起球、不规则褶皱；CG 材质均匀、褶皱走向过于规整。
6. **光影**：真人有复杂环境光遮蔽、镜头景深与噪点；CG 打光干净、阴影边界利落。

### 🔴 判错复盘（本次教训）

第 5、6 张（白蕾丝裙 / 黑西装套裙）我判成真人，理由是"膝盖骨、脚趾、发丝都真实"。
**错在把低优先级证据（手脚细节）压过了高优先级证据（过度完美）。**

现在的渲染/AI 能把**皮肤和肢体做到真人级**，但**不会给你一张有瑕疵的脸**。
⇒ **"过度完美" > "细节真实"**，这是判别时的铁律。

### 交付要求
- 判别结果**先给用户确认**（尤其 C 类），再动笔写提示词。
- 判不准时说清"我倾向哪类 + 依据"，让用户拍板，**别硬猜**。

## 1.3 🔴🔴 提问纪律：一次只弹**一个**问题卡片，绝不并发（2026-10-20 实战事故）

**事故经过**：拿到 4 张参考图后，我在一个回复里**并发调用了两次选项提问**（8 个问题分两张卡）。
用户在第一张卡里全部作答，第二张卡弹出后两个调用**同时返回「被用户中断」** ⇒ 用户的答案一张都没进到我上下文，
我误判成「用户没选」，直接按默认值出稿，用户完全不知情。

**根因**：多个提问卡片并发 ⇒ 后弹出的卡片盖住前一张，用户答完一张后交互状态被打断，两个调用一起被判中断，
**已付出的作答成本作废**。这不是用户操作问题，是提问方式错了。

### 铁律
1. ⛔ **一次回复只弹一个 AskUserQuestion 调用**（哪怕要问 8 项，也得分多轮问，或压缩成 3–4 项后再问第二轮）。
2. ⛔ **禁止在同一回复里并发多个提问卡片**。
3. ✅ **问题数压到 4 个以内一次问完**；超出的项改成「默认 + 你一句话否决」——
   用户明确说过「不要让我打字」「不要让我拖拽」，选项越少越快。
4. 🔴 **兜底判据**：若提问调用返回中断/空结果，**必须显式告诉用户「你的答案没收到，我按默认值出稿了，哪条不对报给我」**，
   绝不能默默当没发生过（默默出稿 = 用户以为你听了他的话，其实你没听）。
5. ✅ **交付优先**：参考图信息足够时，先按 skill §1.1 的默认值出稿 + 标注「这几条是我替你定的」，
   让用户**否决**而不是**重答**——否决成本远低于重答 8 道题。


## 2. 核心铁律（实战踩坑定稿，勿违）
- 🔴 **铁律① 风格完全自适应（最重要）**
  - `<Subject 1>` 的画风 = `<Picture 1>` 的画风（Picture 1 是啥风就是啥风）。
  - `<Video 1>` 环境的画风 = 源视频原本的画风。
  - **参考图与源视频画风一致（或不在意具体风格、让素材决定）时：绝不写死画风词**——不写 `cartoon` / `anime` / `2D` / `photorealistic` / `cel-shaded` / `CG` 等，只写 "rendered in the artistic style of `<Picture 1>`" 跟随式表述。
  - ⚠️ **例外（实战打脸，2026-10-18）**：当 `<Picture 1>` 是**强风格**参考（皮克斯 3D 渲染 / 动漫 / 特定艺术风），而 `<Video 1>` 是**另一种画风**（如真人实拍）时，纯跟随式表述约束力不够，Ref2VA 会把人物画成源视频画风（真人）。此时**必须**在 `<Subject 1>` 描述里**显式点名风格词**（如 `Pixar-style 3D computer-animated render`），再接 `(style from <Picture 1>)`，并单独声明环境保持源视频画风。
  - **判定口诀**：参考图与源视频画风不一致 → 显式写风格词；画风一致 / 不在意具体风格 → 用纯跟随式。
  - 🔴 **但先得判对参考图属于哪一类**（判别方法见 §1.2），三类对应三种写法：

    | 参考图类别 | 源视频是真人实拍时 |
    |---|---|
    | A 真人实拍 | 纯跟随式，**不写死** |
    | B 3D CG 动画系 | 写死 `3D CG rendered character` |
    | C 写实级 CG（像真人但不是） | 写死 `photorealistic 3D-rendered character`（**别用 B 的词，会塑料**） |
- 🔴 **铁律② 标签约定**（官方 ref-en / 铁律④）
  - `<Video 1>` = 源视频（环境 / 运镜 / 背景 / 光线来源）
  - `<Picture 1>` = 参考图（人物身份 / 服装 / 画风来源）
  - `<Subject 1>` = 抽象出的可复用人物单元，正文只认 `<Subject 1>`，不认「主体」中文词
  - 用尖括号 `<...>`，**禁 `@`**（禁 @image1 网页语法）
- 🔴 **铁律③ 参考图折进 Subject**（ref-en L68）：只用来定人物 / 服装 / 风格的图（三视图、定妆图、人设图）**不单列 `<Picture 1>` 条目**，在 `<Subject 1>` 定义句里 cite 出处：`(design from <Picture 1>)`。
- 🔴 **铁律④ Subject 定义句直接平铺特征**（2026-10-08 铁律）：不写 "the same person as in `<Picture 1>`" 指代式开头，H3 每段独立生成须自包含。非人类特征（狐耳 / 狐尾 / 异色瞳 / 机械义肢等）**必须写进特征清单**。
- **铁律⑤ 风格开场位置**：渲染风格描述写在 `[Shot 1]` 之前（1 句）。
- **铁律⑮ 换人场景禁写时间戳**（2026-10-23 用户暴怒纠正：「我什么时候让你写时间戳了？」）：A 写法换人不换戏时，`[Shot 1]` 只写 `performs the same actions as in <Video 1>` + 本段动作/道具描述，**禁止写 `[Shot 1, 0.00s–5.87s]` 这类时间戳**——换人场景动作全由源视频 latent 决定，时间戳多余且占 token，写错还会误导。时间戳只属于**附录 A 的参考生成（重拍）**场景（`At 00:03.000` = 段内绝对时间，多镜时用）。曾犯错：给 03_噶古 出 A 写法稿时从附录 A 搬结构搬错了场景。
- **铁律⑯ 交付必须给完整全稿，禁增量片段**（2026-10-23 用户暴怒纠正：「不要从完整的提示词当中取其中的一段来让我这个替换那个替换的，要完整的呀大哥」「我让你每次都要给我完整的解释」）：任何一轮修改后重出稿件时，**必须把该给的每一份稿从头到尾完整写出**——一采几段就完整写几段（每段全六段一字不缺）、二采几段就完整写几段；禁止只给「把第 X 段换成下面这段」式的增量片段，禁止说「其他不动」。哪怕只改一个词，也是全稿重出。用户要的是直接复制粘贴，不接受拼积木。
- **铁律⑥ 声音**：换人工作流不单独做声音，用源视频音轨，`overall_soundscape` / `non_diegetic_music` 填 `N/A`。
- 🔴 **铁律⑦ 体型必写（画风之外的第二可迁移维度，2026-10-18 实战打脸）**
  - 参考图人物体型（瘦 / 丰满 / 肌肉 / 骨架大小）与 `<Video 1>` 源视频人物体型**不一致**时，**必须**在 `<Subject 1>` 显式点名体型词，例如 `slim / slender build, thin frame, narrow shoulders, small bust, slender waist`；并加反向否定 `NOT the fuller / voluptuous figure of the original person in <Video 1>`。
  - 体型一致时可不写（跟随式即可）。
  - **判定口诀（类比铁律①）**：体型不一致 → 显式写体型词；体型一致 → 跟随。
  - **现实预期**：换人工作流里源视频的肢体几何（肩宽 / 腰臀 / 胸围）是强先验，提示词对体型的控制力**弱于画风与脸**。写全能明显改善，但做不到 100% 还原参考图身材；源视频人物极丰满且动作大时，最靠谱是换体型接近参考图的源视频素材（工作流层，非提示词能解）。
- 🔴 **铁律⑧ 按图所见、禁止编造（应对参考图是上半身 / 正面前身 / 非三视图，2026-10-18 用户强调）**
  - 用户给的参考图**形态任意**：可能是多视图 / 三视图、仅上半身、仅正面前身照、侧面等。**只写图中实际可见的维度**，图里没出现的身体部位（背面、腿、全身比例、侧脸等）**绝不编造**。
  - 对缺失维度：标注「参考图未提供，沿用源视频外观」或留空，**不虚构任何细节**。
  - 体型维度若图只露上半身：只描述上半身可见部分（肩宽、胸部、腰上段），**不写臀 / 腿** —— ⚠️ **唯一例外见铁律⑫：视频露全身时必须补全下半身**。
  - 一句话：**你给什么图，我就按图里看到的长什么样写；图里没有的，我一句都不编。**

- 🔴 **铁律⑨ 视频取景约束（人物描述范围 ≤ 视频实际可见范围，2026-10-18 用户实战打脸）**
  - 参考图（Picture 1）可能是三视图 / 全身图，但**参考视频（Video 1）里人物往往只露出一部分**（坐着被桌子挡住下半身、取景裁到腰、背面不可见等）。人物描述必须受**视频实际可见范围**约束。
  - 视频只露上半身 / 下半身被遮挡时：**不描述、不强制生成下装与腿**；用 `seated, lower body occluded by the table` / `lower body not visible` 这类表述，绝不可写 `flowing A-line skirt falling to mid-calf` / `bare legs` 之类会逼模型「补全」身体、进而**消除遮挡物（桌子）硬画腿、破坏场景**的描写。
  - **实战教训（用户原话）**：曾按三视图全写人物下装，生成时模型为还原裙子与腿，把遮挡的桌子消除、硬画出腿，场景崩坏。
  - **配合关键（用户要求）**：写提示词前，**请用户补充「参考视频的简单描述」**（尤其人物在视频里露出多少、有无遮挡）。若用户未提供，主动问一句「视频里人物露出多少？下半身看得见吗？」；或默认保守处理并标注「未提供视频取景，已按只露上半身保守写，若视频实际露全身请告知」。

- 🔴 **铁律⑩ 一采 / 二采分支（2026-10-19 用户明确工作流结构）**
  - 用户工作流是**二采（二次采样）**结构：第一遍生成（一采）用**完整 REF 六段**提示词；第二遍（二采）**不再需要全套描述**，只需**截取 `<Picture 1>` → `<Subject 1>` 这段人物形象主体描述**（即 `<Subject 1>` 定义句 + 特征平铺，见 §4 二采精简版模板），用于把人物主体喂给二采节点。
  - **写提示词前必须问用户「一采还是二采」（§1.1 第 4 问）**：
    - 选 **一采** → 只给完整 REF 六段（当前默认行为）。
    - 选 **二采** → **同时给两份**：① 一采完整 REF 六段版（供一采用）+ ② 二采精简版（只含 `<Subject 1>` 人物形象主体描述段，不含 `<Video 1>` / `summary` / `retention_analysis` / `detailed_description` / 声音）。
    - 选 **B 原作者精简版 + 二采** → 同样**给两份**：① 一采用**作者原句**（一字不改）+ ② 二采用 **§0.6「B·二采扩展句」**（去 `selected`、显式锚 `<Picture 1>`，零外貌描述）。两份「换谁 / 保留什么」语义一致；扩展句**不得出现任何外貌 / 画风 / 体型描述**——引进来就等于把 B 写成 A。
  - 二采精简版 = 从一采的 `<Subject 1>` 行完整截取（含 `(design from <Picture 1>)`、画风词、体型词、全部特征平铺），**可独立成段直接喂二采**，不依赖 video/summary 等上下文。
  - 一句话：**一采给全套，二采给「一采全套 + 只截 <Subject 1> 的那段」两样。**

- 🔴 **铁律⑪ 长视频分段：跨段逐字一致 + 首帧不写标签（2026-10-21 长视频拼接实战定）**
  - **首帧图在提示词里没有名字，也不该有名字**。`MiniMaxH3AddGuide` 只把首帧图 VAE 编码后塞进
    `minimax_keyframes` 钉在 `frame_idx` 帧（默认第 0 帧），是 **latent 级像素硬约束**，
    **一个字都不往提示词里写**（`comfy_extras/nodes_minimax_h3.py`）。
    ⇒ ⛔ **禁止写 `<Picture 3>` / `<Picture 2>` 之类去指代首帧图**：`<Picture i>` 只由
    `MiniMaxH3ReferenceToVideo.ref_images` 产生，换人工作流只有 1 张参考图，写 `<Picture 3>` = 悬空标签。
    ⇒ ✅ 提示词只负责**语义层的连续**（见 §7.3 延续声明），像素连续性由工作流接线保证。
  - **跨段逐字一致的清单**（任一项漂移 ⇒ 接缝处「闪」）：画风词 · 体型词 · 脸 · 发 · 服装 ·
    环境 · 光线 · 机位 · `<Subject 1>` 定义句。**只改 `[Shot 1]` 的动作描述那一行。**

- 🔴 **铁律⑫ 参考图画幅 < 视频取景 ⇒ 必须补全下半身（2026-10-23 用户强调；铁律⑧ 的唯一例外）**

  - **场景**：参考图只给了脸 / 半身（比如只看到上半身西装），但**视频里人物是全身、下半身看得见**
    ⇒ 提示词**必须把参考图没拍到的下半身补写完整**（下装 / 鞋 / 腿），**不能留空**。
    留空的后果：模型没有依据 ⇒ 下半身被**源视频人物的下装和鞋**带跑 ⇒ **换人只换了一半**。
  - 🔴🔴 **补全的准话（两层，各归各，不许再摇摆，2026-10-23 用户被绕晕后定的）**

    | 层 | **跟谁** | 补什么 |
    |---|---|---|
    | **长什么样**（外观属性） | **跟参考图** | **画风**（动漫 / 真人 / 3D CG，**永不跟随视频**）、配色、材质光泽、繁简、脸 / 发 / 肤色 / 种族 |
    | **能不能做这个动作**（功能属性） | **跟视频** | 品类、版型、鞋种 —— **必须能完成视频里正在做的动作** |

    ⇒ 合起来一句话：**用参考图的颜色和质感，做一件能完成视频动作的衣服。**
    （⛔ 别再把「画风」和「服装风格」混为一谈：画风**永远**锁参考图，跟视频无关。）

  - **例子（照着套）**：
    - 图＝白色高光紧身动漫少女半身 + 视频＝跳舞 ⇒ 补 **白色高光舞蹈服 + 白色软底舞靴**
      （白 + 高光跟图；舞服 / 舞靴的品类跟视频）。
    - 图＝男性人脸（无任何身体信息）+ 视频＝跳舞 ⇒ 补 **能做舞蹈动作的男性身体 + 舞服舞鞋**，画风锁参考图。
    - 图＝一条狗 + 视频＝人跳舞 ⇒ 保留狗的身份特征（品种 / 毛色 / 狗头），身体与动作按视频走，画风锁参考图。

  - ⚠️ **冲突时（参考图服装与视频动作不兼容，如西装 vs 街舞）** ⇒ **保配色材质、换品类**：
    黑西装 ⇒ 黑色修身舞感长裤 + 黑色软底舞鞋。并**主动报用户**：
    「参考图的西装和视频的舞蹈动作冲突，我按『保留黑色 + 西装质感、换成能跳的版型』处理，要不要改？」

  - 🔴 **所以动笔前必须知道「视频里这人在干嘛」**（§1.1 取景 / §8.2.6 看画面）。
    不知道动作 ⇒ **不许瞎补**，先问一句「视频里他在做什么动作？」

  - ⛔ **不编特殊细节**：纹身、疤痕、Logo、图案、奇形鞋、首饰 —— 图里没有就一律不写。
  - ✅ **补完必须主动报给用户核对**：「参考图只到半身，下半身按图里风格延续补为：___；不对你说一声，我改。」
  - 🔴 **与铁律⑧ 的分工（别搞混）**：
    - 铁律⑧ 管「**参考图和视频都看不见**」的维度（背面、脱下的外衣、被桌子挡住的部分）⇒ **不写**；
    - 铁律⑫ 管「**视频看得见、只是参考图没拍到**」的维度 ⇒ **必须补**。
    - 合起来：**上界由视频决定（铁律⑨），视频里露出来的每个部位都必须给到说法（铁律⑫）。**
  - 一句话：**视频里露出来的，一个部位都不能空着；参考图没给的，按图的风格合理补，补了什么报什么。**
  - 每段 `subject_definitions` 仍要**全量重写**（H3 每段独立采样，不自包含就丢特征）。
  - 若已逐字一致仍然闪 → 提示词层面到此为止，改用后期色彩对齐救（`MiniMaxH3ToneCompensate` 等）。

- 🔴 **铁律⑬ 手持物 / 随身道具必须显式声明保留（2026-10-23 用户实跑反馈：第 1 段消失、第 2 段变样）**
  - **场景**：原视频人物手里拿着东西（手机 / 杯子 / 道具 / 武器 / 包…），换人后要**原样保留**。
  - **根因（两层，都得防）**：
    ① `<Picture 1>` 里的人**手里是空的** ⇒ `<Subject 1>` 被定义成「空手的人」，模型照着参考图把东西画没了（**第 1 段消失**）；
    ② 只写「the original person is fully replaced」⇒ 模型把「跟着手一起动的东西」当成人物的一部分一起重画 ⇒ 每段自由发挥（**第 2 段变样**）。
  - ✅ **三处必须同时写**（缺一处就漏）：
    1. `<Subject 1>` 定义句末尾：手中物件**不属于** `<Picture 1>`，来自 `<Video 1>`；
    2. `retention_analysis` 的 `<Video 1>` 行：把 **handheld objects / props** 列进 `fully_preserved`；
    3. `detailed_description` 的 `[Shot 1]`：把「替换」**限定为** body / face / hair / clothing，并明写物件不被替换、不被改形、不消失。
  - 🔑 **最省事的一句**（直接贴进 `[Shot 1]`）：
    `holding the same objects in both hands as the original person in <Video 1>; only the person's body, face, hair and clothing are replaced, the handheld objects keep their exact shape, color, size and material and never disappear.`
  - 分段时 `[Continuation]` 行也要带上 `or the objects she is holding`，否则第 2 段起照样变样。
  - ⛔ 别只写 `all environmental elements stay identical` —— 手持物**不算环境**（它跟着人动），模型不会自动保留。
  - 二采版 `<Subject 1>` 行也要带这句（二采是一采那行的原样截取）。
  - 不知道原视频人物手里拿的是什么 ⇒ 按 §1.1 第 5 项**两段式问**（先问「有没有」，再问「具体是什么」——必须问到能点名的粒度；答「不确定」也要给出处理方式，不许沉默跳过）

  - 🔴 **第二次实测（2026-10-23，B 方向 + 二采留空 ⇒ 道具整批换掉）**：
    **场景**：一采喂作者原句，**二采提示词留空**；原视频女孩双手各持一物（遥控器 + 薯片）从冰箱取出，成片变成**两个空瓶子**。
    **三层根因（叠加，不是单因）**：
    ① 铁律⑬ 本身未执行（无任何手持物声明）；
    ② **二采留空比写错更糟**——连 `Preserve source performance, scene and audio timing.` 这层保底都没了，模型只看到 latent + 参考图、零文本约束（B·二采扩展句就是为这个场景存在的，选 B 却把它省了 = 自断一臂）；
    ③ 道具**零锚定**——换人 LoRA 只锚人物，参考图也只有人；小物件文本不写、图像不给，模型只能按场景强先验发挥（「冰箱 + 双手握持」⇒ **从冰箱拿两个瓶子是它最合理的猜测**）。
    **关键细节**：成片数量猜对了（两个）、类型全错 ⇒ 模型抓到「双手持物」的**结构**、没抓到**语义**。
    ⇒ 🔑 **所以只写 `Keep any object held in the person's hands unchanged.` 不够力——模型压根不知道原物是什么，必须点名道具。**
  - 🔴 **道具描述不算人物描述 ⇒ B 方向下写手持物句不破戒**（与「B 的扩展判据一」配套）：
    手持物保持属于**工作流结构件**那一侧，跟「人物长相 / 画风 / 体型」无关。选 B 的用户常误以为「零描述」连道具也不能写 ⇒ **错，必须写**。判据二的硬检验照样过：删掉道具句，作者原句的哲学不变。
  - ✅ **B 方向现成两句**（二采节点直接喂；双手各持一物要**分别点名**）：
    `Replace the person in <Video 1> with the reference character from <Picture 1>. Preserve source performance, scene and audio timing.`
    `She holds a remote control in one hand and a bag of chips in the other; both objects stay exactly as in <Video 1> — same shape, size, color and position, and never change or disappear.`
  - ⛔ **二采提示词永远不许留空**（B 方向同样）：留空 = 放弃 `Preserve source performance` 保底 + 放弃手持物声明，道具必丢。
- 🔴 **铁律⑭ 精简的禁区：砍装饰，不砍风格；砍细节，不砍比例（2026-10-23 实战：一精简就变真人脸）**
  - **背景**：提示词写太满会稀释"跟随源视频"的指令（作者精简版印证），但**砍错了方向会直接丢画风**。
  - ✅ **可以砍**（图里看得到、纯装饰）：樱桃小嘴、腮红、皮肤白皙、发丝光泽、睫毛、领型袖长等版型细节。
  - 🔴🔴 **绝不能砍**（砍了就会被真人视频带跑）：
    1. `<Picture 1>` 行里的 **`must be rendered in exactly the same artistic style as <Picture 1>`**；
    2. `[Style opening]` 里的 **`in the artistic style of <Picture 1>`**；
    3. **脸型 / 眼睛的比例特征**（`large stylized anime eyes`、`round doll-like face`）——
       🔑 这属于**画风**，不是五官细节：真人视频的比例先验极强，**不写眼睛大小就按真人眼睛画 ⇒ 动漫脸秒变真人脸**；
    4. 体型词（铁律⑦）；
    5. 手持物声明（铁律⑬）。
  - 🔑 **画风词强度分级**（真人视频做源时）：`3D CG rendered character`（弱，可能仍被带偏）
    → **`stylized anime-style 3D CG character`**（推荐，动漫脸用这个）
    → 再加三重反向否定 `NOT a live-action human face` / `do not render realistic human skin texture` / `do not use live-action facial proportions`（最硬）。
  - ⚠️ 若三重反向否定仍出真人脸 ⇒ **不是提示词能救的**，是 LoRA 只换脸不保风格（旧版 `pro4500_1000` 嫌疑大）⇒ 换 `h3_character_swap_v1.5` 试。

，不许猜成「手机」「杯子」等具体物件；用 `the same objects held in the hands of the original person in <Video 1>` 这种**不点名**的写法照样生效。

## 3. 反模式（别做）
- ❌ 画风**一致**时写死 `cartoon / anime / photorealistic` 等词（违反铁律①前半）；但画风**不一致**时反而**必须**显式点名风格词，否则人物被源视频画风带跑成真人（见铁律①例外）
- ❌ 反问用户「你要 A 保持真人还是 B 变动漫」——风格跟随素材即可，无需问
- ❌ 把 `<Picture 1>` 单列条目（违反铁律③）
- ❌ 用中文「主体」指代人物（违反铁律②）
- ❌ 漏掉非人类身份特征（狐耳 / 尾 / 异色瞳等）
- ❌ 体型与源视频不一致时不写体型词（违反铁律⑦，人物被源视频体型带跑成丰满版）
- ❌ 参考图只给上半身 / 正面前身却编造背面 / 腿 / 全身细节（违反铁律⑧，无图虚构）
- ❌ 视频只露上半身 / 下半身被遮挡，却按全身三视图写满下装与腿（违反铁律⑨，模型为补全身体消除遮挡物破坏场景）
- ❌ 参考图只到半身、视频却是全身，却只写上半身不补下半身（违反铁律⑫ ⇒ 下半身被源视频带跑，换人只换一半）
- ❌ 用户明确是二采，却仍只给完整六段、不额外给「<Subject 1> 主体描述段」（违反铁律⑩，二采节点拿不到可直接喂的人物主体）
- ❌ **长视频拼接里写 `<Picture 3>` / `<Picture 2>` 指代「上一段末帧做成的首帧图」**（违反铁律⑪，首帧是 latent 级锚定、在提示词里没有标签，写了是悬空引用）
- ❌ 长视频拼接却三段共用同一份提示词（违反铁律⑪，分段下 `<Video 1>` 只是**当前段**的源素材，动作必须按段写）
- ❌ 长视频拼接里第 1 段也写「延续 / continuation」（第 1 段是开头，没有上一幕可延续）
- ❌ 跨段改动画风词 / 体型词 / 服装颜色（违反铁律⑪，接缝处会闪）

## 3.1 五维人物卡（拿到参考图先做这步，再填 REF 六段）

拿到参考图后，**先产出这张卡**，作为写 `<Subject 1>` 的前置。五维是换人提示词里最关键的「可迁移维度」，**每维严格按图所见填，图未覆盖的标「参考图未提供」**：

| 维度 | 含义 | 写什么（按图所见） |
|------|------|--------------------|
| ① 画风 | 渲染风格 | 真人实拍 / 皮克斯 3D / 动漫 / 水彩… 见铁律①（不一致必须写死） |
| ② 体型 | 身材框架 | 瘦 / 丰满 / 肌肉 / 骨架大小；只写图里可见部分（铁律⑦、⑧） |
| ③ 脸 | 面部特征 | 脸型 / 眼 / 眉 / 鼻 / 唇 / 肤色，平铺不指代 |
| ④ 发 | 发型发色 | 长度 / 卷直 / 发色 / 中分偏分 / 配饰 |
| ⑤ 衣 | 服装 | 单品平铺：上衣 / 下装 / 鞋 / 配饰 / 非人类特征（🔴 铁律⑫：参考图没拍到、但视频看得见的下半身**必须补全**，补了什么要报） |
| ⑥ 视频取景 | 人物在视频里露出多少 | **来自用户提供的视频描述**：全身 / 仅上半身 / 被桌子等遮挡下半身 / 背面不可见。决定人物描述能写到哪（铁律⑨） |

**卡片用途**：内部提取 + 给用户核对「对不对」。用户只看卡，不改就直接据此填 REF 六段生成英文版。
**按图所见示例**：
- 给「皮克斯少女上半身照」→ 画风=皮克斯 3D；体型=上半身可见 slim（不写臀腿）；脸/发/衣=图中所见；无背面则标「参考图未提供背面」。
- 给「真人正面前身照」→ 画风=真人实拍（与源视频一致则不写死）；体型=前身可见；其余按图。

## 4. 通用模板（直接套）

### 英文生成版（复制进工作流）
```
subject_definitions:
<Video 1> is the source footage whose environment, camera movement, action timing, background and lighting must be preserved exactly, in their original style.
<Picture 1> is the reference image defining the identity, facial features, hairstyle, costume and the rendering style of <Subject 1>. <Subject 1> must be rendered in exactly the same artistic style as <Picture 1>.
<Subject 1> is a [性别/种族特征, e.g. young woman / fox-eared girl], [体型特征, 仅写图中所见, 如 slim build / 不填则沿用源视频] (design from <Picture 1>), rendered in the exact artistic style of <Picture 1>: [中性外貌特征平铺：脸型/眼/眉/鼻/唇/发色发型/服装单品/非人类特征].

summary:
[video editing + reference generation] Replace the original person in <Video 1> with <Subject 1> from <Picture 1>. <Subject 1> keeps the artistic style of <Picture 1>; the environment, camera, background and lighting keep the original style of <Video 1>.

retention_analysis:
<Video 1>: fully_preserved - environment, camera, motion, timing, background, lighting in their original style.
<Subject 1>: fully_preserved - body type [if written], facial features, [hair, costume, 非人类特征] and artistic style from <Picture 1>.

detailed_description:
[Style opening] <Subject 1> is rendered in the artistic style of <Picture 1>; the surrounding environment, background and lighting remain in the original style of <Video 1>.
[Shot 1] <Subject 1> performs the same actions as in <Video 1>, from the same camera angle and framing. The original person is fully replaced by <Subject 1>; all environmental elements stay identical to <Video 1>.

overall_soundscape:
N/A

non_diegetic_music:
N/A
```

### 中文对照版（供用户检查，生成仍用英文版）
```
subject_definitions:
<Video 1> 是源视频素材，其环境、镜头运动、动作节奏、背景和光线必须原样保留，保持它们原本的风格。
<Picture 1> 是参考图，定义 <Subject 1> 的身份、面部特征、发型、服装以及渲染风格。<Subject 1> 必须以与 <Picture 1> 完全相同的画风渲染。
<Subject 1> 是[人物描述]、[体型特征, 仅写图中所见, 如 苗条身材 / 不填则沿用源视频]（设计取自 <Picture 1>），以 <Picture 1> 的画风渲染：[中性外貌特征平铺]。

summary:
[视频编辑 + 参考生成] 将 <Video 1> 中的原人物替换为来自 <Picture 1> 的 <Subject 1>。<Subject 1> 保持 <Picture 1> 的画风；环境、镜头、背景和光线保持 <Video 1> 原本的画风。

retention_analysis:
<Video 1>: 完全保留 - 环境、镜头、动作、节奏、背景、光线均保持原本风格。
<Subject 1>: 完全保留 - 体型[若已写]、面部特征、[发型、服装、非人类特征] 以及来自 <Picture 1> 的画风。

detailed_description:
[风格开场] <Subject 1> 以 <Picture 1> 的画风渲染；周围环境、背景和光线保持 <Video 1> 原本的画风。
[镜头 1] <Subject 1> 做出与 <Video 1> 相同的动作，相同的机位与构图。原人物被 <Subject 1> 完全替换；所有环境元素与 <Video 1> 保持一致。

overall_soundscape:
N/A

non_diegetic_music:
N/A
```

### 二采精简版（仅 <Subject 1> 人物形象主体描述，供二采节点直接喂；只在一采基础上截取，不含 video/summary/retention/detailed/声音）

> ⚠️ 本节仅 **A 路径**使用；选 B 写法时二采走 §0.6「B·二采扩展句」，不要截 `<Subject 1>`（B 没有 Subject 段可截）。

**英文（复制进二采节点）**
```
<Subject 1> is a [性别/种族特征] (design from <Picture 1>), [体型特征, 仅写图中所见] rendered in the exact artistic style of <Picture 1>: [中性外貌特征平铺：脸型/眼/眉/鼻/唇/发色发型/服装单品/非人类特征，与一采 <Subject 1> 完全一致].
```

**中文对照（供核对）**
```
<Subject 1> 是[人物描述]（设计取自 <Picture 1>），[体型特征, 仅写图中所见] 以 <Picture 1> 的画风渲染：[中性外貌特征平铺，与一采 <Subject 1> 完全一致]。
```

> 注：二采版就是把一采 `<Subject 1>` 那一行原样搬过来（含画风词 / 体型词 / 全部特征 / 反向否定），不增不减；视频取景、summary / retention / detailed 等环境相关约束在二采里不需要重复。画风不一致时仍保留 `3D CG rendered character` 等风格词（这是人物身份的一部分，二采也要）。

## 5. 交付约定
- 先给**英文生成版**，紧接一份**完整中文对照版**（用户英文看不懂，需中文逐段核对）。两段六段式结构严格一一对应。
- 不反问。素材风格由提示词的「跟随式」表述自动适配，无需让用户选 A/B。
- 多段连续时，每段 `subject_definitions` 重复写（H3 每段独立生成）。
- 🔴 **生成前必确认视频取景（铁律⑨）**：若用户未提供「参考视频里人物露出多少、有无遮挡」，主动问一句或默认按「只露上半身」保守写并标注。人物描述不越界到视频看不见的区域，避免模型消除遮挡物破坏场景。
- 🔴 **生成前必问采样轮次（铁律⑩）**：动笔前先问「一采还是二采」。选二采 → **A 写法**交付 = ① 一采完整 REF 六段版 + ② 二采精简版（仅 `<Subject 1>` 主体描述段，两份特征完全一致）；**B 写法**交付 = ① 作者原句（一字不改）+ ② B·二采扩展句（§0.6）。
- 🔴🔴 **文件夹模式文件名铁律（2026-10-19 实战踩坑，用户因此误以为错配、暴怒两次）**
  - **触发**：用户在 §1.1 第 5 问选了「A. 文件夹模式」（XH-图片列表 + XH-提示词表 节点循环批量跑 N 张）。
  - **规则**：三个文件夹（参考图 / 一采提示词 / 二采提示词）里的文件**必须严格同名 + 统一加 `01_`~`NN_` 两位数字前缀**（不足两位补零）。第 1 张示例：
    `参考图/01_二当家.jpeg` ↔ `一采提示词/01_二当家_一采.txt` ↔ `二采提示词/01_二当家_二采.txt`
    三端「前缀数字 + 主体名」完全一致 ⇒ 第 N 段永远对应同一个人，不会错位。
  - **🔴 为什么必须加前缀（根因，已用节点源码实跑验证，不是猜测）**：XH 节点排序 = `os.listdir()` 后用 `_natural_key` 排序，`_natural_key = [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", text)]`（图片端 `local_image_api.py:30` 与提示词端 `chain_prompt/nodes.py:276` 逐字相同）。对中文 `t.lower()` **不产生拼音**，实际按 **Unicode 码位**比（`二`=20108 < `动`=21160）→ 节点第 1 段是「二当家」；而 **Windows 资源管理器按拼音排**（动漫男在前）。**两套排序不同 ⇒ 用户肉眼顺序 ≠ 节点调用顺序 ⇒ 误判为错配**。
  - **加前缀后四序合一**：os.listdir 原始枚举序 = Unicode 码位序 = 拼音序 = 数字序，**四者完全一致**，肉眼与节点再无分歧。
  - **交付时务必执行的配套动作**：
    1. **生成前先提醒用户**：「文件夹模式下，参考图、一采、二采三个文件夹里的每张文件都要加 `01_`、`02_`… 数字前缀且同名，否则会错位。」不要让用户事后自己发现。
    2. 若由我**直接生成文件夹**，我负责加前缀 + 跑对齐校验，六项全绿再交付。
    3. 数字前缀**位数不限**（1 位 / 2 位 / 3 位都可以）：`1_`、`10_`、`101_`、`112_` 都会被 `_natural_key` 当成**数值**比较，按 `1 < 2 < 10 < 99 < 101 < 112` 正确排序，**不会 bug**。若想文件名长度对齐美观，可按文件总数零填充成统一位数（1~9 张用 1 位、10~99 用 2 位、100+ 用 3 位），但**这只影响美观，不影响排序正确性**。真正的雷区是「纯中文名无数字前缀」——那才会触发码位 vs 拼音的错位。
    4. 改名后**必须让用户在 ComfyUI 重新载入文件夹**（文件名变了，节点缓存是旧的）。
    5. ⚠️ **禁止往任一文件夹丢无关文件**（随手截图 `123.png`、`.txt` 笔记等）——会令该文件夹整体错位一位、连带后面全错。加料后用校验脚本复查。
  - **反模式**：❌ 文件夹模式却用纯中文名（无数字前缀）→ 节点按码位排、用户按拼音看，顺序错位且难察觉；❌ 一采/二采文件不带 `_一采`/`_二采` 后缀导致同名冲突；❌ 往文件夹塞无关文件不自知。

## 6. 示例
### 示例：银发狐耳少女（三视图：特写脸 + 正面 + 背面）
关键特征：银白长发（多股编发垂背）、异色瞳（一碧绿一冰蓝）、大狐耳（左耳银色金属护耳饰）、白绒毛领、象牙白浮雕暗纹幻想裙 + 红腰带红飘带、蓬松白狐尾、灰白短靴带毛边。非人类特征（狐耳 / 狐尾 / 异色瞳）全部写进 `<Subject 1>`。英文版结构同 §4 模板，`<Subject 1>` 描述句替换为上述特征平铺。

## 7. 单人长视频拼接（无声版）

> 🔴 **动笔前先走 §8 分段帧数询价 SOP**（直接问 24fps 总帧数 T → 复述确认 → 摆方案问段数 → 平均 → 报末段差值）。
> 段数 N 决定要交付几份提示词，**帧数没定就别开始写**。

> 走这条分支的判据：长视频切成 N 段循环跑，**每段用上一段生成结果的最后一帧当作本段首帧**，最后拼起来。
> 单人的意思是：**从头到尾只换一个人**，所有段共用同一张 `<Picture 1>`、同一个 `<Subject 1>`。

### 7.1 跟单段换人的三个差异

1. **`<Video 1>` 的语义变了** —— 分段工作流里喂给 `ref_videos` 的是**当前这一段**的源素材，不是整条视频。
   ⇒ 但**素材是走端口喂的，不是走文字**：提示词里的 `<Video 1>` 只是占位符，**每轮自动指向本段素材**，
   文字层**不需要跟着段改**。🔴 所以**纯换人时 N 段共用 2 份提示词就够**（§7.3.1），
   只有「跨段要改戏 / 要写具体动作」才按段写（§7.7）。
2. **首帧图不写标签**（最容易写错，见 7.2）。
3. **跨段逐字一致**，只改动作那一行（铁律⑪）。
4. 🔴 **交付形态：每段给一份完整整份，禁止拼装**（2026-10-23 用户当场骂出来的）：
   ⛔ **不许写**「复制上面整份 + 只多加这一行」「在框 1 基础上加一行」「其余照抄模板 A」这类话 —— 这是多此一举；
   ✅ **第 1 段、第 2 段、第 3 段… 每段都各给一份从头到尾完整、能独立粘贴的提示词**，
   用户复制 → 粘贴 → 完事，**零拼装、零二次加工**。我多打几百字不算成本，用户自己拼装才算成本。
   （「框 3 留空、节点自动复用框 2」是**节点层面的省事**（§7.3.1），不是**写稿层面可以省**——写稿一律给全。）

### 7.2 🔴 首帧图为什么不能写 `<Picture 3>`

`MiniMaxH3AddGuide` 做的事就这一句（官方源码 `comfy_extras/nodes_minimax_h3.py`）：

```python
keyframe = {"resolved_frame_index": 0, "latent": vae.encode(frames)}
positive = conditioning_set_values(positive, {"minimax_keyframes": keyframes})
```

- 它把首帧图 VAE 编码后**钉在第 0 帧的 latent 上**，属于 **latent 级像素硬约束**，
  **一个字都没往提示词里写** ⇒ 首帧图在提示词里**没有名字，也不该有名字**。
- `<Picture i>` 只由 `MiniMaxH3ReferenceToVideo.ref_images` 产生：**接了几张参考图就有几个 `<Picture i>`**。
  换人工作流只有 1 张（人物参考图），写 `<Picture 3>` = 指向一张不存在的图 = **悬空标签**。
- ✅ 正解：**像素连续性交给工作流接线，提示词只管语义层的连续**（7.3）。

### 7.3 第 1 段 vs 第 2 段起：只差一行

- **第 1 段**：它是开头，**没有首帧图**，也没有上一幕 ⇒ **不写延续声明**，正常开场即可。
- **第 2 段起**：在 `detailed_description` 里 `[Style opening]` 之后、`[Shot 1]` 之前，插入 `[Continuation]` 一行。

延续声明（英文，原样复制）：
```
[Continuation] The opening 22 frames (about 0.92 seconds) are a carried latent continuation from the preceding segment: this segment begins exactly at the frame where the previous segment ended. <Subject 1> resumes the pose and motion from that exact frame without restarting the action, cutting to a new shot, or changing camera framing, lighting, wardrobe, identity or position; preserve character positions, environment, motion, camera path, lighting, color and sound before introducing new action.
```
延续声明（中文对照，仅供核对）：
```
[延续] 开头 22 帧（约 0.92 秒）是从上一段延续过来的锁定内容：本段从上一段结束的那一帧精确开始。<Subject 1> 从该帧的姿态与动作继续，不重新起势、不切新镜头、不改机位/光线/服装/身份/位置；在引入新动作前，保持人物位置、环境、运动、相机路径、光线、色彩和声音。

**🔴 升级版说明（2026-10-24 导演台取经）**：以上延续声明已融合导演台（TimelineDirector）的 `_inject_continuity_instruction` 设计——① 显式声明「开头 22 帧（约 0.92 秒）是延续过来的锁定内容」（导演台原句：`The opening 00:00.000-00:00.917 is a carried latent continuation from the preceding segment.`）；② 保持维度从旧版 3 个（身份/服装/位置）扩到导演台同款 7 个（位置/环境/**运动**/相机路径/光线/色彩/声音），**motion 是新增关键项，直管动作节奏接缝**。overlap ≠ 22 时，把「22 frames / 0.92 seconds」按实际帧数改（帧数 ÷ 24 = 秒数）。§7.5 完整模板中的同一句已同步升级，别只看一处。
```

### 7.3.1 🔴 到底要写几份提示词？（2026-10-23 用户质疑「写 N 段多此一举」+ 源码实证）

> **结论先给：纯人物替换（只换人、不改戏）⇒ 最多写 2 份，不是 N 份；1 份也能跑。**
> **段数 N 只决定帧数表（§8），不决定提示词份数。**

**① 源码实证（`chain_prompt/nodes.py` 的 `XH_ChainPromptSelector`）**

循环体内取段号就这两行（本机源码 `:445` / `:456`）：

```python
# 起始索引口接了线时（本机一采/二采 #554.start_index 连的是 #552 XHForLoopStart 的循环索引）
pos = (f2 % n) if loop else min(f2, n - 1)     # f2 = 循环索引 + 起跑偏移

# 循环体内按轮次
pos = (t2 % n) if loop else min(t2, n - 1)     # t2 = turn + off + start_offset
```

`n` = **实际填了内容的提示词框数**。`loop=False`（默认）⇒ `pos = min(轮次, n−1)` ⇒
**轮次超过份数就钳在最后一份，自动复用**。

推演（N = 4 段）：

| 你填了几份 | 第 1 段 | 第 2 段 | 第 3 段 | 第 4 段 |
|---|---|---|---|---|
| **1 份** | 第1份 | 第1份 | 第1份 | 第1份 |
| **2 份（默认推荐）** | 第1份（无延续） | 第2份（有延续） | 第2份 | 第2份 |
| 4 份 | 各段独立（**纯换人时纯属浪费**） | | | |

🔴 **「第 3 段照抄第 2 段」是多余的**——把框 3 留空即可，节点自动复用第 2 份。
（本机一采/二采 `#554` 存档实测：`num_slots=2`、只有框 1 和框 2 有内容 ⇒ 从来就是 2 份在跑。）

**② 三种档位怎么选**

| 档位 | 什么时候用 | 怎么做 |
|---|---|---|
| **2 份（默认）** | 绝大多数：一条镜头、只换人 | 框1 = 模板 A（无 `[Continuation]`）、框2 = 模板 B（有）；`num_slots=2` |
| **1 份** | 一条镜头、只换人，且**不想写延续声明**（接续全交给 AddGuide latent + 裁头 22 帧） | 只填框1、`num_slots=1`。⚠️ 接缝闪帧风险比 2 份略高（缺文字层行为约束） |
| **N 份** | 跨段**要改戏**（不同动作 / 机位 / 服装 / 场景）——那已经不是纯人物替换 | 见 §7.7 |

**③ `loop` 开关必须保持 `False`**

`loop=True` ⇒ `pos = t2 % n` ⇒ 2 份时第 3 段会**绕回第 1 份**（那份没有 `[Continuation]`）⇒ 接缝丢失延续约束。
本机一采/二采 `#554` 存档 `loop=False` ✅，**别改它**。

### 7.4 模板 A：第 1 段（英文生成版，可直接复制）

```
subject_definitions:
<Video 1> is the source footage of this segment, whose environment, camera movement, action timing, background and lighting must be preserved exactly, in their original style.
<Picture 1> is the reference image defining the identity, facial features, hairstyle, costume and the rendering style of <Subject 1>. <Subject 1> must be rendered in exactly the same artistic style as <Picture 1>.
<Subject 1> is a [性别/种族特征, e.g. young woman], [体型特征, 仅写图中所见] (design from <Picture 1>), rendered in the exact artistic style of <Picture 1>: [中性外貌特征平铺].

summary:
[video editing + reference generation] Replace the original person in <Video 1> with <Subject 1> from <Picture 1>. <Subject 1> keeps the artistic style of <Picture 1>; the environment, camera, background and lighting keep the original style of <Video 1>.

retention_analysis:
<Video 1>: fully_preserved - environment, camera, motion, timing, background, lighting in their original style.
<Subject 1>: fully_preserved - body type [if written], facial features, hair, costume and artistic style from <Picture 1>.

detailed_description:
[Style opening] <Subject 1> is rendered in the artistic style of <Picture 1>; the surrounding environment, background and lighting remain in the original style of <Video 1>.
[Shot 1] <Subject 1> performs the same actions as in <Video 1>, from the same camera angle and framing. The original person is fully replaced by <Subject 1>; all environmental elements stay identical to <Video 1>.

overall_soundscape:
N/A

non_diegetic_music:
N/A
```

**中文对照（供核对）**
```
subject_definitions:
<Video 1> 是本段的源素材，其环境、镜头运动、动作节奏、背景和光线必须原样保留，保持它们原本的风格。
<Picture 1> 是参考图，定义 <Subject 1> 的身份、面部特征、发型、服装以及渲染风格。<Subject 1> 必须以与 <Picture 1> 完全相同的画风渲染。
<Subject 1> 是[人物描述]、[体型特征, 仅写图中所见]（设计取自 <Picture 1>），以 <Picture 1> 的画风渲染：[中性外貌特征平铺]。

summary:
[视频编辑 + 参考生成] 将 <Video 1> 中的原人物替换为来自 <Picture 1> 的 <Subject 1>。<Subject 1> 保持 <Picture 1> 的画风；环境、镜头、背景和光线保持 <Video 1> 原本的画风。

retention_analysis:
<Video 1>: 完全保留 - 环境、镜头、动作、节奏、背景、光线均保持原本风格。
<Subject 1>: 完全保留 - 体型[若已写]、面部特征、发型、服装以及来自 <Picture 1> 的画风。

detailed_description:
[风格开场] <Subject 1> 以 <Picture 1> 的画风渲染；周围环境、背景和光线保持 <Video 1> 原本的画风。
[镜头 1] <Subject 1> 做出与 <Video 1> 相同的动作，相同的机位与构图。原人物被 <Subject 1> 完全替换；所有环境元素与 <Video 1> 保持一致。

overall_soundscape:
N/A

non_diegetic_music:
N/A
```

### 7.5 模板 B：第 2 段起（英文生成版，可直接复制）

🔴 **与模板 A 唯一的差别就是 `detailed_description` 里多了一行 `[Continuation]`**，其余全部逐字照抄模板 A。

📌 **写稿不许省**（铁律 4）：交付时第 3 段、第 4 段… 也要**各自完整写出**，别让用户在框 2 上改。
（节点层面第 3 段起会自动复用框 2（§7.3.1），**填框时留空即可**——但**写出来的稿子必须每份都完整**。）

```
detailed_description:
[Style opening] <Subject 1> is rendered in the artistic style of <Picture 1>; the surrounding environment, background and lighting remain in the original style of <Video 1>.
[Continuation] The opening 22 frames (about 0.92 seconds) are a carried latent continuation from the preceding segment: this segment begins exactly at the frame where the previous segment ended. <Subject 1> resumes the pose and motion from that exact frame without restarting the action, cutting to a new shot, or changing camera framing, lighting, wardrobe, identity or position; preserve character positions, environment, motion, camera path, lighting, color and sound before introducing new action.
[Shot 1] <Subject 1> performs the same actions as in <Video 1>, from the same camera angle and framing. The original person is fully replaced by <Subject 1>; all environmental elements stay identical to <Video 1>.
```

**中文对照（供核对）**
```
detailed_description:
[风格开场] <Subject 1> 以 <Picture 1> 的画风渲染；周围环境、背景和光线保持 <Video 1> 原本的画风。
[延续] 开头 22 帧（约 0.92 秒）是从上一段延续过来的锁定内容：本段从上一段结束的那一帧精确开始。<Subject 1> 从该帧的姿态与动作继续，不重新起势、不切新镜头、不改机位/光线/服装/身份/位置；在引入新动作前，保持人物位置、环境、运动、相机路径、光线、色彩和声音。
[镜头 1] <Subject 1> 做出与 <Video 1> 相同的动作，相同的机位与构图。原人物被 <Subject 1> 完全替换；所有环境元素与 <Video 1> 保持一致。
```

> `[Shot 1]` 里的动作描述**按本段源素材写**（每段的 `<Video 1>` 是不同的一小段），这是分段模式下唯一允许跨段变化的地方。

### 7.6 交付前自检（分段版专用）

- [ ] 提示词表**只填 2 框**（框1 无 `[Continuation]` / 框2 有），**不是 N 框**；框3 起留空由节点自动复用（§7.3.1）
- [ ] 全文搜不到 `<Picture 2>` / `<Picture 3>`（只有 `<Picture 1>`）
- [ ] 所有段的 `<Subject 1>` 定义句**逐字相同**（画风 / 体型 / 脸 / 发 / 衣 一个词都不改）
- [ ] 所有段的环境 / 光线 / 机位描述**逐字相同**
- [ ] 只有 `[Shot 1]` 的动作描述按段变化
- [ ] `overall_soundscape` 与 `non_diegetic_music` 都是 `N/A`（无声版）

### 7.7 什么时候才真的要写 N 份（命中任一才按段写，否则一律 2 份）

1. **跨段改戏**：不同段不同动作 / 机位 / 服装 / 场景 —— 本质是分段导演，不是换人。
2. **要写具体动作**：舞蹈分解、打斗招式、复杂运镜 ⇒ `[Shot 1]` 不能只写「跟随 `<Video 1>`」，
   必须按段写具体动作。**这时必须先看画面**（§8.2.6：给 3–5 张关键帧，或给视频路径本地抽帧），否则写不出来。
3. **段落在硬切两侧**：§8.2.5 按切点分段时，切点前后是两个不同镜头 ⇒ 环境 / 机位描述要跟着换。

🔴 **反例（不用写 N 份）**：15 秒女性跳舞、只把人换掉 ⇒
动作由本段 `<Video 1>` 参考视频给，`[Shot 1]` 一句 `performs the same actions as in <Video 1>` 通吃所有段
⇒ **2 份搞定**（框1 无延续、框2 有延续，第 3 段起自动复用框2）。

## 8. 🔴 分段帧数询价 SOP（§7 的前置流程——先算帧数，再写提示词）

> **适用范围**：只在 §0.5 选到 **A 长视频分段拼接** 时走；B / C 不涉及分段，跳过本章。
> **位置**：必须在动笔写 REF 六段**之前**走完——段数 N **只决定帧数表**；
> 提示词份数**与 N 无关**，默认恒定 **2 份**（§7.3.1），只有跨段改戏才按段写（§7.7）。
>
> 🔴 **总帧数不是靠问出来的，是「读」出来的**：用户工作流里 `🔁XH-加载视频` 节点底部那条绿色信息条
> **已经写明 24fps 下的总帧数**。第一句要的是那条信息，不是「你知道多少帧吗」。见 §8.2。

### 8.0 🔴 先钉结论，再问细节（2026-10-23 用户骂点，勿犯）

用户问「H3 的算法是不是 17k+5、是不是所有秒数都要往它走」时，**第一反应必须是给出确定结论 + 查算表**，
**不许上来就抛问题卡**问「你视频多少秒 / 想切几段」。

> 用户原话：「你能理解我说的吗？你就他妈上来就反问」。
> 他要的顺序是：① 确认规格 → ② 看到秒数怎么换算 → ③ 每段该填多少。
> **信息不够才问，且问在结论之后。**

### 8.1 H3 帧数规格（源码实证，别再每次去查）

出处：ComfyUI 本体 `comfy_extras/nodes_minimax_h3.py`（本机 0.42.0 实测）

| 项 | 值 | 源码位置 |
|---|---|---|
| 帧率 | **24 fps 写死** | L34 `FPS = 24` |
| 合法帧数 | **17k+5**（k≥0） | L38 `while n % 17 != 5: n += 1` |
| 吸附方向（生成端） | **向上**跳到最近刻痕 | 同上 |
| 训练安全区 | **124 – 362 帧**（5.17s – 15.08s） | `length` tooltip 原文：`trained range is ~124-362, longer is untested` |
| 参数范围 | default 124 / min 5 / max 3600 / step 17 | `EmptyMiniMaxH3LatentAV.length` |

🔴 **反向坑（必须讲）**：`ref_videos` 喂进去的**源视频是向下截断**（L331 `while n % 17 != 5: n -= 1`），
与生成端的向上吸附**方向相反** ⇒ 素材段不按 17k+5 切，尾巴几帧会被悄悄砍掉。

**秒 → 帧速查**（想要 N 秒就填右边那个，**别填 N×24**）：

```
5s→124   6s→158   8s→192   10s→243   11s→277   12s→294
13s→328  14s→345  15s→362  20s→481   25s→600   30s→736
```

### 8.2 🔴 第一步：直接问总帧数（2026-10-23 用户定：别绕，直接问）

**第一句话就问总帧数，别绕**（用户 2026-10-23 原话：「你直接问用户要准确的呀，不要瞎猜行不行？」「你他妈直接问视频总时长多少帧？」——此前本条写「别问帧数、去要信息条」，与 §8.2.0 纪律①自相矛盾，已按用户要求推翻）。

**话术（照抄）**：

> 「这条视频总共多少帧？24 帧下的总帧数，直接报数。」
> （用户报秒数也行，但**秒数只是过渡值，唯一真值是 24fps 总帧数 T**；能要帧数就要帧数。）

**信息条降级为备选**：用户手边开着 ComfyUI、或报的数对不上时，再要那一行来自证 / 校验——`🔁XH-加载视频` 节点底部的绿色信息条，解析规则见下表。

**话术（照抄）**：

> 「先不用算帧数——把 **XH-加载视频** 节点底部那条绿色小字**整行**发我
> （在「视频文件」下面、预览图上面那行，截图或直接粘文字都行）。
> 里面已经写着 24 帧下的总帧数和时长，我直接从里面读。」

**信息条长什么样**（真实样例：30fps / 503 帧源视频）：

```
1080×1920 · 30.00→24.00 帧/秒 · 503→402 帧（每5帧丢1帧）· 16.77 秒 → 将加载 402 帧
└分辨率┘   └源帧率→目标帧率┘  └源帧数→24fps总帧数┘  └──时长──┘    └本次实际加载┘
```

**解析规则（照表取数，别猜）**：

| 信息条里出现 | 取哪个数当 T（24fps 总帧数） |
|---|---|
| `A→B 帧`（有箭头 = 重采样激活） | **B**。箭头左边 A 是源帧数（30fps 域），**丢掉不用** |
| 只有 `· N 帧`（没箭头，帧率本来就是 24） | **N** |
| 尾部有 `· 第 X–Y 帧` 或 `· 选段 a–b 秒` | 用户**已设了选段** ⇒ `将加载` 只是这一段。**先追问**：跑整片，还是只跑这一段？ |
| 尾部有 `· 预览已关` | 与计算无关，忽略 |
| `将加载 N 帧` 与总帧数**不相等** | 同上，说明有选段/上限，先问清楚再算 |

🔴 **两个帧域别搞混（换错全盘错）**：

| 域 | 数 | 用途 |
|---|---|---|
| 源域（30fps） | 503 帧 | **只用来看视频多长，绝不参与计算** |
| 输出域（24fps） | 402 帧 = **T** | 分段、`length`、`起始帧`、`取多少帧` **全用这个** |

源码实证：`image_tools/py/video_load.py:638` `_eff_rate = force_rate if force_rate > 0 else fps`；
`:663` `_start_sec_equiv = _start_frame / _eff_rate` ⇒ `start_frame` / `frame_count` 两个口的单位
**就是 24fps 输出帧**。分段表输出的整数也是这个域，**直连即可，中间不要换算**。

**兜底**（用户没这个节点 / 视频没加载 / 只报了秒数）：按 `秒×24` 估 T，并**明说这是估算**，
让他去节点上核对一眼。⚠️ 估算值只用来给方案，**报给用户的最终帧数必须是他确认过的 T**。

### 8.2.0 🔴🔴 询价卡片两条死纪律（2026-10-23 用户当场骂出来的）

**① 不许我替他猜数值 —— 卡片选项里禁止出现「10 秒 / 20 秒 / 30 秒 / 408 帧」这种枚举**

- 问「总时长 / 总帧数」时，选项**只能放路线，不能放我猜的数字**：
  - ✅ `知道，我在输入框填准确值` ／ `不知道，你按我给的秒数估算并标注误差`
  - ⛔ `10 秒` / `20 秒` / `30 秒` / `408 帧` —— 全是瞎猜。用户原话：「你他妈瞎猜嘛……你直接问用户要准确的呀，不要瞎猜行不行？」
- 卡片自带自由输入框，**具体数字一律让他在框里写**；问题正文里写清「要准确值，别让我替你猜」。
- 🔴 秒数本身也只是过渡值，**唯一真值是 24fps 下的总帧数 T**；能直接要帧数就直接要帧数。

**② 他一旦选了「我报数」= 硬中断，本轮到此为止**

- 用户选「知道，我报数」（或任何表示数字他自己给的选项）⇒ **立刻停止一切后续动作**：
  ⛔ 不算分段 ⛔ 不摆方案 ⛔ 不写提示词 ⛔ 不输出交付表 ⛔ 不替他填默认值。
- 本轮回复只干一件事：**等这个数字**（一句话：「报吧，几帧？」）。
- 🔴 数字到手前擅自往下跑 = 替他填空，必被骂。T 没落地 ⇒ §8.2.1 ① 那些「带数字的方案」根本没得算，也不许算。
- 收到数字后先**复述一遍确认**（「T = XXX 帧，对吧？」），再进 §8.2.1。

### 8.2.1 拿到 T 之后：三步问答（一次一张卡）

| 步 | 问什么 | 用户没想法时 |
|---|---|---|
| ① | **你设备一次最多能跑几秒？** —— 走 §8.2.2，段数由「T + 设备上限」**推算**出来，不再让他拍脑袋选段数 | 他没概念就给档位 5/6/7/8/9/10 秒让他点 |
| ② | **每段有没有指定帧数？** 有就报，我校验 17k+5 并告知差几帧 | 走 §8.3 平均分配 |
| ③ | 出表 + **报末段差值**（§8.4，不许省、不许含糊） | — |

> 🔴 第 ① 步**不许空问**「你想切多粗 / 切几段」——那是让他做题。
> 正确：先摆方案（「2 段 × 226 帧（每段 9.4 秒，1 条接缝）还是 3 段 × 158 帧（每段 6.6 秒，2 条接缝）？」），
> 他只需挑一个。这跟 §8.0「先给结论再问」是同一条纪律。

### 8.2.2 🔴 设备单次上限 → 段数推算（2026-10-23 用户要求新增；优先级高于「分几段」）

> **为什么要问这个**：同样一条视频，8G 本地和云端能跑的段长差一大截，段数不该让用户拍脑袋定。
> 正确顺序是 **T（总帧数）+ 设备单次上限 ⇒ 段数 N**，段数是**算出来的**，不是选出来的。
> 本节取代 §8.2.1 表格第 ① 步里的「分几段」，第 ① 步改问「设备一次最多跑几秒」。

**① 怎么问（秒数档位 + 自定义）**

- 问题正文（照抄）：「按你现在的**分辨率 + 步数 + 本地/云端**，一次（一段）最多能跑几秒？
  **5 / 6 / 7 / 8 / 9 / 10 秒**，或者直接在输入框报你自己的秒数。」
- 🔴 **正文必须把 6 个档位全列出来**让他一眼看到；卡片选项受工具限制只能放 4 个时，
  放 `6 秒` / `7 秒` / `9 秒` / `我在输入框填自己的秒数`，**具体秒数仍以他填的为准**。
- ⛔ 别替他写「你大概能跑 8 秒吧」——那是猜；让他点/填。

**② 秒 → 网格段长换算**（`L_max` = 不超过设备上限的最大 17k+5 值；超 362 一律按 362 封顶）

| 设备一次能跑 | = 帧数 | 网格内最大段长 L_max | 判定 |
|---|---|---|---|
| 5 秒 | 120 | 107 | ❌ **低于训练下限 124，该档没有合法段长** |
| 6 秒 | 144 | **141** | ✅ |
| 7 秒 | 168 | **158** | ✅ |
| 8 秒 | 192 | **192** | ✅ |
| 9 秒 | 216 | **209** | ✅ |
| 10 秒 | 240 | **226** | ✅ |
| 12 秒 | 288 | **277** | ✅ |
| 15 秒 | 360 | **345** | ✅（官方上限 362 = 15.08 秒，再高按 362 封顶） |

> 5 秒档的处理：**别直接给他 107 帧**（低于训练下限，容易崩/画质崩）。
> 报告：「5 秒 = 120 帧，网格上最大只有 107（< 124 下限）⇒ 要么**超一点按 124 帧（5.17 秒）**跑，
> 要么降分辨率 / 降步数把上限提到 6 秒以上。」让他挑。

**③ 段数推算算法（脚本实算，禁止心算）——「跑满上限 + 覆盖序列」口径（2026-10-23 订正）**

```
L      = min(align_dn(设备上限秒 × 24), 362)    # 网格内不超过设备上限的最大段长
cov(N) = L + (N-1) × (L-22)                     # ⚠️ 步长是 (L-22) 不是 L：段间 22 帧重叠给 AddGuide 锚定
N      = 满足 cov(N) ≤ T 的最大 N               # 每段都跑满上限 ⇒ 段数最少
候选A = N 段全整长 L                   成品 cov(N)            差值 = T − cov(N)（正 = 丢尾）
候选B = N+1 段，末段按剩余取（两种取法都算，取好的那个）：
        Y = align_dn(剩余) 若 ≥124  ⇒ 成品 ≤ T（丢尾）
        Y = align_up(剩余) 若 ≥124  ⇒ 成品 ≥ T（多出，跑完裁尾）
=> 取 |差值| 最小的那个交付（并列取段数少的），差值必须报给用户
```

⚠️ **为什么不用「先均分再校验」（旧口径，2026-10-23 废弃）**：

```
L = align_up( (T + 22*(N-1)) / N )   从 N=1 试到 12    ⛔ 别再用
```

两个坑（都是实算踩出来的）：
① **白白浪费设备能力** —— T=520 / 6 秒档旧口径算成 5 段 ×124，明明能跑 141；
② **误判无解** —— T=409 / 6 秒档旧口径判「无解」，实际「3 段 ×141、成品 379、丢尾 30 帧」完全可跑
   （2026-10-23 的 `17_粉头` 就是这么跑通的）。

✅ **附带好处**：`cov(N) ≤ T` 天然保证 `T − 末段起点 ≥ L` ⇒ **末段参考素材永远完整、零缺口**，不用再单独验算。

**④ T × 设备上限 速查表**（脚本实算，`overlap=22`，格式 `段数 / 前几段L / 末段Y / 成品帧`）

| T（帧/24fps）| 6s | 7s | 8s | 9s | 10s | 12s | 15s |
|---|---|---|---|---|---|---|---|
| 240（10.0s） | 2段/141×1+124/243/-3 | 1段/158/158/+82 | 1段/192/192/+48 | 1段/209/209/+31 | 1段/226/226/+14 | 1段/277/277/-37 | 1段/345/345/-105 |
| 360（15.0s） | 3段/141×2+124/362/-2 | 2段/158×2/294/+66 | 2段/192×2/362/-2 | 2段/209×1+175/362/-2 | 2段/226×1+158/362/-2 | 1段/277/277/+83 | 1段/345/345/+15 |
| **396（16s）** | 3段/141×3/379/+17 | 3段/158×2+124/396/+0 | 2段/192×2/362/+34 | 2段/209×2/396/+0 | 2段/226×1+192/396/+0 | 2段/277×1+141/396/+0 | 1段/345/345/+51 |
| **408（17s）** | 3段/141×3/379/+29 | 3段/158×2+141/413/-5 | 2段/192×2/362/+46 | 2段/209×2/396/+12 | 2段/226×1+209/413/-5 | 2段/277×1+158/413/-5 | 1段/345/345/+63 |
| 480（20.0s） | 4段/141×3+124/481/-1 | 3段/158×3/430/+50 | 3段/192×2+141/481/-1 | 2段/209×2/396/+84 | 2段/226×2/430/+50 | 2段/277×1+226/481/-1 | 2段/345×1+158/481/-1 |
| 600（25.0s） | 5段/141×4+124/600/+0 | 4段/158×4/566/+34 | 3段/192×3/532/+68 | 3段/209×3/583/+17 | 3段/226×2+192/600/+0 | 2段/277×2/532/+68 | 2段/345×1+277/600/+0 |
| 720（30.0s） | 6段/141×5+124/719/+1 | 5段/158×5/702/+18 | 4段/192×4/702/+18 | 4段/209×3+158/719/+1 | 4段/226×3+124/736/-16 | 3段/277×2+209/719/+1 | 2段/345×2/668/+52 |
| 960（40.0s） | 8段/141×7+124/957/+3 | 7段/158×6+141/957/+3 | 6段/192×5+124/974/-14 | 5段/209×5/957/+3 | 5段/226×4+141/957/+3 | 4段/277×3+192/957/+3 | 3段/345×2+311/957/+3 |

> 表里没有的 T 就跑 ③ 的算法现算，**别插值、别估**。

**⑤ 差值接受不了时（新口径几乎不会「算不出」）——三条出路让他挑**

> 🔴 **判「无解」之前必须先问 §8.2.4 时长容忍度**：绝大多数无解在允许**丢尾**后立刻变有解。
> 实例：T=396 + 6 秒档（L=141）⇒ 新口径**直接算出** 3 段 ×141（起点 0/119/238）、成品 379、丢尾 17 帧；
> 允许丢尾 ⇒ 直接用；要求一帧不差 ⇒ 换 7 秒 / 9 秒 / 10 秒 / 12 秒档（表里这四档都是 396 **零误差**）。

实例：T=240 + 15 秒档（L=345）⇒ 只能跑 1 段 345，**比目标多 105 帧（4.4 秒）要裁尾** ⇒ 差值太大；
  换 6 秒档 ⇒ 2 段 141+124、成品 243、**只多 3 帧** ⇒ 可接受。

- **A 提设备上限（推荐）**：降分辨率 / 降步数 / 换云端，把上限提到 7 秒 ⇒ 立刻变 3 段 158/158/124。
- **B 掐短视频**：问他「末端还能再丢几秒？」掐到能跑的量再算（丢帧规则见 §8.4）。
- **C 多跑一段 + 尾裁**：末段填到 ≥124 的合法值，成品会比目标多出几十帧，跑完裁尾（多花一轮，且末段参考会缺）。

🔴 无解**不许硬凑**——别给他 107 帧这种低于下限的段长，也别把段长顶到设备上限之外。

**⑥ 写进交付表**：交付表首行加一句
`设备单次上限 __ 秒 ⇒ L_max = __ 帧 ⇒ 段数 N = __（由 T=__ 推算，非拍脑袋）`。

### 8.2.3 完整对话节奏（照这个走）

```
我：把 XH-加载视频 底部那条绿字整行发我，我直接读总帧数。
用户：（截图）1080×1920 · 30.00→24.00 帧/秒 · 503→402 帧（每5帧丢1帧）· 16.77 秒 → 将加载 402 帧
我：读到 24fps 下共 **402 帧**（源 30fps 503 帧，重采样后 402 帧，16.75 秒）。
    402 超过单段上限 362，必须分段。两个方案：
    ① 2 段 × 226 帧（每段 9.42 秒，1 条接缝），末段 209
    ② 3 段 × 158 帧（每段 6.58 秒，2 条接缝），末段 141
    挑哪个？
用户：2 段
我：（§8.5 交付表 + §8.4 末段差值 + 2 份提示词）
```

402 帧这两个方案是脚本实算 + 素材网格校正后的**真实可执行值**（`T=402, overlap=22`）：

| 段数 | 段1 | 段2 | 段3 | 成品 | 末尾裁 | 判定 |
|---|---|---|---|---|---|---|
| 1 | length 413 | — | — | 413 | — | ❌ 超训练上限 362（能跑但 untested） |
| **2** | length 226 / 起点 0 / 取 226 | length 209 / 起点 204 / 参考可用 198→192 | — | **413** | **11** | ✅ 接缝最少 |
| **3** | length 158 / 起点 0 / 取 158 | length 158 / 起点 136 / 取 158 | length 141 / 起点 272 / 参考可用 130→124 | **413** | **11** | ✅ 每段更稳 |
| 4 | length 124 / 起点 0 | length 124 / 起点 102 | length 107 / 起点 306 / 参考 96→90 | — | — | ❌ 末段 107 < 124，崩 |

🔴 **为什么末段会「参考不够」？** 成品长度是 `length` 决定的（413 帧，正确），但**末段的参考素材**短了：
T=402 不在 17k+5 刻度上（`402 % 17 = 11`），末段可用 `198` / `130` 也不在刻度上，
被 H3 **向下**截断成 `192` / `124`，而 length 是 `209` / `141` ⇒ **参考比生成短 17 帧（0.7 秒）**，
即末段最后 0.7 秒没有动作参考、由模型自己续。`T % 17 ≠ 5` 时这个缺口恒为 17 帧。

**补法（二选一，报告时让用户挑）**：
- **A 就这样**（推荐）：末段最后 0.7 秒模型自由续，慢动作/静态收尾基本看不出。
- **B 参考补齐**：末段起点**往前挪 11 帧**（2 段：204→193 ⇒ 可用正好 209，落在网格上），
  但重叠会变成 **33 帧**，**必须同时把裁头节点（#690/#674 的 `start_index`）从 22 改成 33**，
  否则多出 11 帧重复。

### 8.2.4 🔴 时长容忍度（掐帧 / 丢尾之前必问，2026-10-23 新增）

问法（一张卡）：「成品时长必须**精确等于原视频**，还是可以**短一点 / 长一点**？」
选项：`一帧不差` / `可以短 0.5–1 秒（丢尾）` / `可以短 1–3 秒` / `长一点无所谓，我后面自己裁`

- **可以短（推荐）** ⇒ 走**丢尾**：末端几帧不加载，成品 = 实际覆盖量，**零尾裁、末段参考齐全**。
  算法：给定段长 L，覆盖序列 `cov(N) = L + (N−1)×(L−22)`，取 **≤ T 的最大值**，差额就是丢尾帧数，**必须报出来**。
  实例：T=396、L=141 ⇒ 覆盖 141 / 260 / 379 / 498，取 **379（3 段）**，**丢尾 17 帧 = 0.71 秒**，
  末段起点 238、素材剩 158 ≥ 141 ⇒ 参考完整。
- **一帧不差** ⇒ 等分常常**算不出正好覆盖**（覆盖值只在离散序列上）⇒ 走 §8.2.2 ⑤ 无解处理，**不许硬凑**。
- **长一点无所谓** ⇒ 取 >T 的最小覆盖，跑完裁尾（末段素材必然不够、参考有缺口，且多花一轮）。

🔴 **能丢尾就别裁尾**：丢尾 = 少加载几帧（参考齐全 + 成品零误差）；裁尾 = 多生成一段（末段没参考 + 多跑一轮）。

### 8.2.5 🔴 原视频有没有硬切 / 转场（接缝藏哪儿，只有用户知道，2026-10-23 新增）

问法（一张卡）：「原视频中间有没有**硬切、转场、黑场、突然换机位**？大概在第几秒？」
选项：`没有，一条镜头到底` / `有，我报秒数` / `不确定，按等分跑`

- **有硬切** ⇒ **放弃等分，按切点分段**：分段起点 = `切点秒 × 24`（切点后的第 1 帧）。
  接缝落在切点上最干净——那里本来就是跳变，latent 接续不会穿帮。
- 🔴 切完每段仍必须满足：① 落在 17k+5 网格；② `124 ≤ 段长 ≤ L_max`（设备上限）。
  不满足就**合并相邻段**（合并后仍 ≤ L_max）或**把切点挪 ±几帧**到最近的合法起点。
- **没有 / 不确定** ⇒ 走 §8.3 等分，并在交付里注明「等分未避开硬切；若成片接缝穿帮，把切点秒数报我重算」。

### 8.2.6 🔴 素材怎么给：默认**不主动要原视频**（2026-10-23 用户提问后定）

> 用户问：「我是不是直接给你原视频效果更好？分析视频会不会太慢太麻烦？」
> 结论：**默认不要**。只有命中 ③ 的场景才要，而且**优先要「3–5 张关键帧截图」，其次才是整段视频抽帧**。

**① 三种给法的取舍**

| 给法 | 我能拿到什么 | 代价 | 什么时候用 |
|---|---|---|---|
| 信息条 + 参考图 + 口述（**默认**） | T、人物卡、参考图画风、取景（靠他口述） | 零 | 一条镜头到底、动作简单、只换人不改戏 |
| **关键帧截图 3–5 张**（推荐加料） | 视频取景 / 遮挡 / 源视频画风 / 大致动作 | 几乎零（他 `Win+Shift+S` 截、`Ctrl+V` 粘） | 拿不准取景、画面有遮挡物、想确认源视频画风 |
| 原视频抽帧（本地 ffmpeg，**不用上传**） | 上面全部 + **硬切位置 + 具体动作** | 30–60 秒 + 吃上下文 | 转场多、动作复杂要写具体 `[Shot 1]`、分段点要钉切点 |

**② 我能自己分析原视频（本机有 ffmpeg，2026-10-23 实测）**

- 本机 PATH 里有 **ffmpeg 8.1.1**（WinGet 安装），**给他要视频绝对路径即可本地抽帧**，
  **不用他上传、不吃他网速**——这点要主动说明，他常担心"传视频麻烦"。
- 均匀抽帧：`ffmpeg -i "视频绝对路径" -vf "fps=1/2,scale=960:-1" -frames:v 10 "输出目录/seg_%02d.jpg"`
  长视频（>1 分钟）别整段抽，用 `-ss` 只抽可疑区间。
- 抽完逐张看，判四项：**取景（全身/半身/遮挡）**、**源视频画风（真人 / CG）**、**硬切位置**、**人物动作**。
- 🔴 **别默认跑**：先问他要不要，他说要再抽。他嫌慢/嫌麻烦时绝不自作主张。

**③ 命中任一 ⇒ 主动要画面（先要截图，不是先要视频）**

1. 拿不准视频取景（半身？被桌子挡？背面？）—— 铁律⑨，写错会消除遮挡物 / 写到视频看不见的部位
2. 怀疑有硬切 / 转场 / 换机位 —— §8.2.5，分段点要钉在切点上
3. 要写**具体动作**而不是「跟随源素材」—— 舞蹈 / 打斗 / 复杂运镜
4. 源视频画风判不准（真人 vs 写实级 CG）—— §1.2，判错后面全错

话术（照抄）：「这几种情况给我 **3–5 张关键帧**就行（首帧 / 末帧 / 中间几帧），
或者把视频路径发我，**我本地抽帧看，不用你上传、不占网速**。」

### 8.3 平均分配（两种口径，按工作流选）

- **口径 A · 无重叠**（工作流不裁头帧时用）：
  `每段 L = align(T / N)`
- **口径 B · 有重叠（推荐）**（配 `XHH3LatentContinuation`，`overlap_frames=22`，每段要裁掉头 22 帧）：
  第 2 段起每段**净增 = L − 22** ⇒ `L = align( (T + 22×(N−1)) / N )`

🔴 **算出来的数填哪两个口**（`🔁XH-加载视频` 上就这么接，单位都是 24fps 输出帧，**不换域**）：

| 段 | 「起始帧（接分段表）」填 | 「取多少帧（接分段表）」填 |
|---|---|---|
| 1 | `0` | `L` |
| n（2 ≤ n < N） | `(n−1) × (L−22)` | `L` |
| N（末段） | `(N−1) × (L−22)` | 填 `Y`（**不是 L**；见 §8.4，剩余不够时节点会自动截短） |

> 头 22 帧是故意与上一段尾巴重叠的（供 latent 接续），**跑完靠 §7 里那个"裁头 22 帧"节点剪掉**，
> 所以「取多少帧」要填含重叠的 L / Y，不是净长。

> 🔴 **别用「前几段跑满 + 末段吃余数」**——那会算出 39 / 56 帧这种畸形末段，
> 远低于训练下限 124，必崩。等分能保证每段都落进 124–362。

**总时长 → 推荐方案速查（口径 B，已含末段实际值，脚本算出非手写）**：

| 总时长 | 总帧数 | 段数 | 前几段每段 | 末段填 | 成品总帧 | 末尾裁掉 | 末段比标准短 |
|---|---|---|---|---|---|---|---|
| 10s | 240 | 1 | — | **243** | 243 | 3 | — |
| 15s | 360 | 1 | — | **362** | 362 | 2 | — |
| 20s | 480 | 2 | 260 | **243** | 481 | 1 | 17 |
| 25s | 600 | 2 | 311 | **311** | 600 | 0 | 0 |
| 30s | 720 | 3 | 260 | **260** | 736 | 16 | 0 |
| 40s | 960 | 3 | 345 | **328** | 974 | 14 | 17 |
| 50s | 1200 | 4 | 328 | **294** | 1212 | 12 | 34 |
| 60s | 1440 | 5 | 311 | **294** | 1450 | 10 | 17 |

> 「末尾裁掉」= 成品比目标多出的帧，跑完直接裁尾即可。
> 「末段比标准短」= 0 表示末段和前面每段一样长。**所有数字都是 17k+5 网格上的合法值。**

### 8.4 🔴 末段差值报告（强制项，必须说清「多几帧 / 少几帧」）

平均完**末段往往对不上 17k+5**，这是正常的。但**不许只说「末段随便填」**，必须给出确定数和差值：

1. 前 N−1 段净覆盖 `C = L + (N−2)×(L−22)`（**N=2 时 C = L**；**N=1 特判**：末段就是唯一一段，`Y = align(T)`，**不加 22**）
2. 末段净需求 `R = T − C`；若 `R ≤ 0` ⇒ 段数过多，N 减 1 重算
3. 末段实际要填 `Y = align(R + 22)` 🔴 **+22 是开头要被裁掉的重叠，别漏**（漏了就会算出 175 这种错误值）
4. **报告三件事**：
   - **成品多出几帧** = `(C + Y − 22) − T` ⇒ 末尾裁掉这么多
   - **末段比标准段短多少** = `L − Y`（为 0 表示末段和前面一样长）
   - **是否跌破训练区**：`Y < 124` ⇒ 明说「低于官方训练下限 124，可能不稳」，并给两个出路：
     ① **减一段**（N 减 1 重新等分，末段自然变长）
     ② **末段按 124 跑满**，多出的尾巴裁掉（更稳，代价是多生成一点）

**话术模板（照抄，别自己发挥）**：

> 「末段实际只需要 X 帧，但 X 不在 17k+5 的刻度上，所以你要填 **Y** ——
> 也就是**比实际需求多跑 (Y−X) 帧**，跑完把末尾 (Y−X) 帧裁掉就行。
> 它比前面每段的 L 帧**短了 (L−Y) 帧**。」
>
> 若 Y < 124 再补一句：「⚠️ Y 低于官方训练下限 124，可能不稳。要么**少切一段**（改成 N−1 段重新平均，
> 末段就变长了），要么**末段按 124 跑满**、多余的裁掉。」

### 8.4.1 🔴 素材帧数（「取多少帧」）也必须落网格，否则被悄悄砍

`MiniMaxH3ReferenceToVideo` 处理 `ref_videos` 的来源码（`comfy_extras/nodes_minimax_h3.py:331-333`）：

```python
while n % 17 != 5: n -= 1      # 🔴 向下！不是向上
frames = frames[:n]
```

⇒ **给 198 帧会被砍成 192，凭空少 6 帧**；给 130 会砍成 124。跟生成端（向上 `n += 1`）方向**相反**。
`ref_videos` 的官方 tooltip 还写着 `Reference video frames at 24 fps (2-15s)` ⇒ **素材段 ≤ 362 帧**。

**报告纪律**：每段都要算一遍「填的值 → 实际参考会截成多少」，并写进交付表。
末段尤其容易踩（剩余帧数几乎不可能正好在刻度上）。**只说"填 209"而不说"参考实际只得 192"，就是骗人。**

🔴 **别把「参考帧数」和「成品长度」搞混**（2026-10-23 我在这里错过一次）：
本工作流里 `XH-加载视频.图像 → XHImageResizeV2 → MiniMaxH3ReferenceToVideo.ref_videos`
（实测 #516→#463→#136）⇒ 素材是**参考视频**，**成品帧数 = `length`**，跟素材长度无关。
素材短了只是**参考不全**（末段尾几帧模型自由发挥），**不会让成品变短**。

### 8.5 交付表模板（算完就按这个给）

```
总时长 __ 秒 = __ 帧（24fps）｜分 __ 段｜口径 B（含 22 帧重叠）｜设备单次上限 __ 秒 ⇒ L_max = __

| 段 | length 填 | 起始帧（**两个数**） | 时长帧（取多少帧） | 说明 |
|---|---|---|---|---|
| 1 | L | 默认 `0` ／ 真数 **0** | L | 首段不裁头 |
| 2 | L | 默认 `0` ／ 真数 **L−22** | L | 跑完裁头 22 |
| 3 | L | 默认 `0` ／ 真数 **2×(L−22)** | L | 跑完裁头 22 |
| N（末段）| Y | 默认 `0` ／ 真数 **(N−1)×(L−22)** | Y | 比标准短 L−Y；末尾再裁 成品−T 帧 |

接缝提示：每段生成后裁掉头 22 帧再拼（首段不裁）；拼接总长 ≈ __ 帧。
```

### 8.5.1 🔴 起始帧为什么要给两个数（2026-10-23 用户要求 + 源码/工作流实证）

- **默认填 `0`（不用管）**：`XH-加载视频` 的 `start_frame` / `frame_count` 在工作流里**连着 `🔁XH-分段表`**
  （实证：一采/二采工作流 `#516.start_frame` link=1247、`#516.frame_count` link=1248，源头都是 `#599 XHSegmentTable`；
  控件 `widgets_values` 那两位确实是 0）。ComfyUI **连线优先于手填** ⇒ 控件留 0，每轮自动拿到该轮真起始帧。
- **真数**：① **断开分段表、手动单跑某一段**时填它；② 用来**核对接线对不对**——第 2 段跑出来起始帧若不是 `L−22`，就是线没连上。
- ⛔ **警告**：源码注释 `video_load.py:521` 原话「`frame_count > 0` 即帧模式（优先级高于秒模式）；两个都填 0 = 不用」
  ⇒ **`start_frame=0` 但 `frame_count>0` 仍然走帧模式，而且真的从第 0 帧取 N 帧**。
  （tooltip 那句「填 0 = 不用帧模式」指的是**两个口都填 0**，别读错。）
  只有在**口上连着分段表**时这个 0 才会被连线值覆盖；一旦**断开连线手填 0**，第 2 段真的从视频开头取素材 ⇒ **不会续接**，画面跳回开头。


> 🔴 表里所有帧数都是 **24fps 输出帧域**（不是源视频的 30fps 帧数），且必须落在 17k+5 网格上。
> 交付时**连"填哪个口"一起写**，别只丢一串数字让用户自己猜。

### 8.6 完整演示

**入口 A · 用户报了总帧数（首选，2026-10-23 用户定：直接问、别绕）** → 见 §8.2.2（402 帧实例，2 段 / 3 段方案均已实算）
**入口 A′ · 用户贴了信息条（备选，报数对不上或要自证时）** → 按 §8.2 解析表读 T

**入口 B · 用户只报秒数（兜底，没加载节点时）**：用户答「15 秒」

- ① 总时长 15 秒 → ② 不知道精确帧数 → 按 15×24 = **360 帧（估算）**
- ③ 360 < 362（训练上限）⇒ **1 段就够，不用分**
- ④ 无指定帧数 → `Y = align(360) = 362`
- ⑤ 报告：「15 秒直接 **1 段跑完**，`length` 填 **362**。成品 362 帧，比目标**多 2 帧**，末尾裁掉。
  参考素材只有 360 帧、会被截到 **345** ⇒ 最后 17 帧（0.7 秒）参考不足、模型自由续。
  不想这样的话，视频掐到 362 帧（15.08 秒）再导，或就接受这 0.7 秒。」

**若用户坚持分 2 段**（T=360, N=2）：

- `L = align((360+22)/2) = align(191) = 192`
- `C = 192`，`R = 360−192 = 168`，`Y = align(168+22) = align(190) = 192`
- 报告：「两段**都填 192**。成品总长 `192 + (192−22) = 362` 帧，比目标**多 2 帧**，末尾裁掉。
  末段和第一段一样长，没有缩短。」

🔴 **末段真的会变短的例子（25 秒 / 3 段，T=600, N=3）**：

- `L = align((600+22×2)/3) = align(214.7) = 226`
- `C = 226 + (226−22) = 430`，`R = 600−430 = 170`，`Y = align(170+22) = 192`
- 报告：「前两段各 **226**，末段 **192** —— 末段比前面**短 34 帧**。
  成品 `430 + (192−22) = 600` 帧，**不多不少正好**，无需裁剪。」

> ⚠️ 写这块时我第一版把末段算成 `align(168)=175`（漏了 +22）和「末段可缩到 244」（244 不是网格值），
> 都是错的。**末段必须 `align(R+22)`，且结果只能是 17k+5 网格上的值。**

---

## 附录 A：作者 Akatz 3×10 完整写法原文（A 写法同源实证，2026-10-23 逐字抄录）

**来源**：作者仓库 `akatz-ai/h3-relay` 的 `example_workflows/H3-Relay-FastH3-Akatz-3x10-Ultimate.json`。
**定位**：这是**参考生成（T2VA，重拍新镜头）**，不保留源视频表演；换人系那一句才是「保留源表演只换人」。
**用途**：不是让你照抄，是**对照基准**——本 skill 的 A 写法（小黑优化版六段）与它同构，抄它之前先看原文，确认自己没跑偏；也用来回答「作者完整写法长什么样」。

### A.1 全局提示词全文（作者原文，一字未改）

```
subject_definitions:
<Subject 1> is Akatz, the young female cyberpunk katana fighter defined by <Picture 1>, <Picture 2>, and <Picture 3>: preserve the same pale face, amber-orange eyes, long flowing blue-black hair with heavy bangs, slim athletic proportions, glossy dark-blue leather jacket, fitted black clothing, orange harness straps, fingerless gloves, utility holsters, buckled black combat boots, and black-sheathed katana with a cyan-to-magenta reflective edge.
<Subject 2> is the rain-soaked neon alley and street defined by <Picture 4>: dark towers, graffiti-covered walls, cyan and magenta signs, parked futuristic cars, steam vents, and deep puddle reflections.
<Subject 3> is the steep cyberpunk stairwell and connected service architecture defined by <Picture 5>: layered landings, black railings, cyan directional markings, dense vertical signs, exposed rock and industrial structure, and deep descending perspective.

continuity_rules:
Create one continuous premium live-action anime action film. Preserve <Subject 1>'s exact face, amber eyes, hair, bangs, body proportions, jacket, black clothing, orange straps, gloves, holsters, boots, and katana. Preserve travel direction, rain, illumination, weapon state, guard design, drone design, and geography across incoming H3 history. Every new segment begins from the exact incoming visual and audio moment without a reset, recap, fade, flash, title, or establishing cut. Keep action fast but physically readable. No blood, gore, dismemberment, duplicated protagonist, costume changes, or unexplained teleportation.

visual_style:
Cinematic semi-realistic cyberpunk anime rendered like a high-budget live-action film: crisp facial anatomy, deep blacks, cobalt-blue shadows, magenta and crimson highlights, controlled bloom, wet reflective materials, energetic camera movement, coherent motion blur, and readable choreography.

audio_rules:
Continuous heavy rain and neon-city ambience carry across every segment. Katana rings, laser passes, boots, fabric, impacts, drone rotors, doors, and room tone synchronize precisely with visible action. No dialogue unless explicitly written in the shot prompt.
```

### A.2 第一镜 detailed 全文（作者原文，一字未改；后两镜同构，只换 `[Shot N]` 动作行与时间戳）

```
summary:
Akatz escapes armored guards through the neon alley, deflects laser fire, defeats two pursuers without gore, destroys a drone, and keeps running around the corner toward the stairwell.

detailed_description:
[Shot 1] Continue from a low rear three-quarter tracking view inside <Subject 2>. <Subject 1> sprints through heavy rain while four faceless black-armored guards pursue twenty meters behind and fire narrow red laser pulses. Her boots splash through puddles, her blue-black hair and orange straps stream naturally, and the camera tracks at waist height without losing her face in profile.
[Shot 2] At 00:03.000, the camera whip-pans to a frontal medium-wide view as <Subject 1> pivots while still moving, draws the katana, deflects one laser pulse into a wall showering blue-white sparks, ducks beneath a second pulse, and uses the flat and hilt to knock two guards off balance. They fall safely into puddles; no blood or gore.
[Shot 3] At 00:06.500, she turns the alley corner. A compact black pursuit drone dives from above. The camera arcs beside her as she makes one clean rising cut through the drone, its two sparking halves tumble behind her, and she accelerates toward the cyan-lit entrance of <Subject 3>. End with her left boot crossing the stairwell threshold at full running speed while the remaining guards round the wet corner behind her.

overall_soundscape:
Continuous heavy rain, neon transformer hum, distant traffic, running boot splashes, three sharp laser passes, katana draw and metallic ring, armor impacts, drone rotors, one synchronized blade strike, falling metal, and fast breathing.

non_diegetic_music:
An original dark synthwave chase pulse at approximately 150 BPM begins with tight electronic drums and low distorted bass; it continues without resolving at the segment boundary.
```

### A.3 从作者这儿能学的 9 条（按对我们的价值排序）

1. **场景也定义成 Subject**：作者把 `<Subject 2>`（雨巷）/`<Subject 3>`（楼梯井）都用参考图锁死，`detailed_description` 里直接引用。我们只锁人物 ⇒ **参考图里带了明确场景时，照作者这套把场景也升成 `<Subject N>`**，别让 H3 自由发挥背景。
2. **`defined by <Picture 1>, <Picture 2>, and <Picture 3>: preserve …`**：一次列全该角色所有参考图编号 + preserve 清单。我们常只写 `<Picture 1>` ⇒ 多图时**编号必须列全**，漏一张 = 那张图的特征不进模型。
3. **continuity_rules 里那句「无重置」长句**：`Every new segment begins from the exact incoming visual and audio moment without a reset, recap, fade, flash, title, or establishing cut.` —— 比我们的 `[Continuation]` 一个词强得多。**接缝处改用这句**（或中英对照保留），一行 `[Continuation]` 压不住重新起势。
4. **负向清单写进 continuity_rules**：`No blood, gore, dismemberment, duplicated protagonist, costume changes, or unexplained teleportation.` 按题材替换词条即可，**别省略**（ duplicated protagonist / costume changes 是长视频高频翻车点）。
5. **`visual_style` 独立成段**，且给的是可执行形容词（`crisp facial anatomy, deep blacks, cobalt-blue shadows, magenta and crimson highlights, controlled bloom`）不是「高质量」这种空话。⇒ 我们的画风铁律⑭照这个粒度写。
6. **`[Shot N]` 时间戳是段内绝对时间**（`At 00:03.000` = 段内第 3 秒），不是相对上一镜。多镜时照此写，别写「然后 / 接着」。
7. **`Continue from a low rear three-quarter tracking view inside <Subject 2>`**：第一镜就写明机位高度（`waist height`）+ 构图 + 与主体的关系，且 `without losing her face in profile` 这种**显式保脸**。我们写机位时常只写「跟拍」⇒ 补高度 + 补保脸。
8. **物理可读性兜底**：`Keep action fast but physically readable.` + 动作逐帧可核对（`passes beneath the door with only centimeters of clearance`）。⇒ 动作行写清**因果与余量**，别只写「快速移动」。
9. **音频三件套**（`audio_rules` / `overall_soundscape` / `non_diegetic_music`）+ 对白标签 `<d>[English] Ginger soda. Lots of ice.</d>`。**换人工作流默认沿用源视频音轨，这三件套整体不用**；只有「要说话 / 要配乐」的场景才抄对白标签写法。

### A.4 什么时候才动这套

- 用户要**重拍**（不接受源视频表演）且给了多张参考图 ⇒ 直接按 A.1/A.2 结构出稿。
- 用户只要**换人保表演** ⇒ 仍走 B（作者原句）或 A（六段），本附录仅作对照。
- 铁律冲突时：**本 skill 的铁律优先**（⑬ 手持物、⑭ 精简不砍画风等都是实战坑，作者没踩过不代表不用防）。

### A.5 导演台（TimelineDirector）四层一致性机制 —— 2026-10-24 源码取经

对象：`custom_nodes/ComfyUI-MiniMaxH3-TimelineDirector`（segment_video_sampler.py / minimax_h3_finite_segments.py / experimental_latent_guide.py / drift_control_av.py 全读）。它段间接续靠四层，缺一层漂移就上来：

1. **latent 尾部直拷 + noise_mask 硬锁**（`_apply_linear_temporal_noise_mask`）：把上一段 latent 尾 22 帧直拷进本段 target_latent 开头，mask 前 22 帧 = 0（完全保留不去噪）、后 = 1；音频最后 8 个 token 用余弦渐变释放（audio_soft_release）。
2. **Drift-Control 动态掩码**（`install_drift_control_av_model`）：sampler 层 `denoise_mask_function` + 模型层 `APPLY_MODEL` wrapper 双装；prefix 12 步内前 8 步权重 1.0 完全锁、后 4 步锥形衰减，比值 = next_sigma / current_sigma 跟着调度走；SelfLift 模式 hard_lock 两阶段都只读。
3. **SelfLift 内置两阶段**：低清预采 → lift → 高清精采在同一个 sampler 里完成，外加 `selflift_low_resolution_carry` 把上一段低清状态传给下一段——**没有任何 SeparateAV/Upscaler/ConcatAV 拆装链，mask 全程不丢**。
4. **接缝提示词代码自动注入**（`_inject_continuity_instruction`）：第 2 段起自动往 `[Shot 1]` 后插延续声明（声明开头 0.917s 是 carried latent continuation + 7 个保持维度），注入失败直接报错，不靠用户手写。

**与我方工作流的差距清单（按杀伤力排）**：

| # | 机制 | 导演台 | 我方（二采外挂链） |
| --- | --- | --- | --- |
| 1 | 二采结构 | SelfLiftSampler 内置两阶段，mask 不丢 | ❌ 一采 noise_mask 在 SeparateAV→Upscaler→ConcatAV 链上被丢弃 ⇒ 二采全区域等权去噪，段头 22 帧锁定失效 = **段头动作节奏突变的结构性根因** |
| 2 | 接缝提示词 | 代码自动注入 + 声明延续窗口 | 手写 `[Continuation]`，已升级为融合版（§7.3） |
| 3 | 低清 carry | 跨段传递 | 无 |
| 4 | 音频 | locked/muted/soft 三态 + 音频同步裁 overlap | 音频口全空 |
| 5 | 裁头 | `images[trim_frames:]`，段 1 overlap=0 | 同款（XHImageRangeFromBatch start=22 + is_first 开关）✓ |

**结论**：Drift-Control 和裁头双方对齐，唯一硬伤是二采拆装链丢 mask。修两条路：① 提示词层零风险——用升级版 `[Continuation]`（声明窗口 + motion，已进 §7.3/§7.5）；② 结构层大改——二采换成不丢 mask 的结构，须另存新文件再动，动前给方案给用户过目。
