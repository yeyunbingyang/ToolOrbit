---
name: H3-Image图像提示词
description: MiniMax H3 Image（33B 图像模型，文生图 + 参考图编辑）提示词生成。当用户要写 H3 Image / H3-Image / 图像模型的提示词、生图 caption、图像编辑指令，或提到 PE / 提示词扩写器 / 毛绒狐狸海报范例 / 6步 CFG1 / JsonExtractString 时使用。按官方 PE 规范直接产出可粘进 ComfyUI prompt 框的英文长 caption，跳过加载慢的本地 PE 模型。与视频 H3 的三段式字段写法互斥，禁止混用。
agent_created: true
source_tool: ComfyUI 官方 MiniMax H3 Image 文生图 / 图像编辑模板
source_folder: F:\soft\ComfyUI\tools\💚【MinimaxH3-image】\H3-Image图像提示词
---

# H3-Image 图像提示词

## 0. 这个技能解决什么

官方 ComfyUI 模板里挂了一个 PE（Prompt Enhancer / Prompt Expansion，提示词扩写器）：一个会先思考再动笔的语言模型，把用户一句短指令改写成一段很长的、可直接渲染的英文 caption。它不是采样参数，也不是 LoRA，而是一个**独立的文本生成模型**：

- 官方仓库 `MiniMaxAI/MiniMax-H3-Image-PE` 用的是 Qwen3.8-27B FP4；ComfyUI 模板换成 Qwen3.5 9B w4a8（约 6.8–7.3 GB）；托管服务里等价物叫 `H3-Image-Context-IR`。
- 模板参数：temperature 1.0、top_p 0.95、top_k 20、max_length 8192/8196、thinking 开启、开启推理保留，输出严格 JSON。
- 为什么要它：H3 Image 是 6 步蒸馏、CFG 1、无负向分支，采样端没有任何可调旋钮，短句信息量不够模型没法脑补，所以把"脑补"提前外包给一个会推理的语言模型。

**用户侧的痛点**：这个 9B 模型每次跑图都要加载进显存/内存，慢，且权重固定、不会按需变化。本技能把 PE 的整套写作规范固化下来，由智能体直接写出等价的成品 caption，用户把 `Enable PE?` 保持 False 即可，省掉模型加载，还能按具体题材灵活调整。

**硬规矩**：本技能只服务 H3 **Image 图像模型**。视频 H3 的 `integrated_multimodal_description` / `overall_soundscape` / `non_diegetic_music` 三段式、`[Shot N]` 分镜、`<d>` 对白、`<Subject N>` 保留度标记那套属于视频 H3 的提示词技能（本包不包含，也不依赖），两套互不通用，禁止混用、禁止把视频字段写进图像 caption。

## 1. 开工先判模式

| 条件 | 模式 | 骨架 | 尺寸来源 |
|---|---|---|---|
| 纯文字需求、无参考图 | T2I 文生图 | 单段英文长 caption（六层骨架） | ResolutionSelector |
| 用户给了参考图 / 要改图 / 要换装换景 | Edit 图像编辑 | 短指令式 caption，带 `<Picture N>` 定位 | 跟随输入图（GetImageSize） |

有参考图却写成纯 T2I caption，等于把"保留什么"全交给模型猜，一致性必崩。

## 2. T2I 文生图：单段英文长 caption 的六层骨架

按官方 3308 字符范例（见 `references/案例_毛绒狐狸海报.txt`）拆出来的固定顺序，一整段、不分段、不加小标题：

1. **一句话定调**：`The image is a ...` 开头，写清图像类型 + 主体 + 场景 + 具象色名 + 光线方向 + 阴影性质。例：`... drawn in a warm, fairly saturated palette: clear sky blue deepening toward the top, rich burnt-sienna and terracotta ... with bright afternoon sun from the upper left and crisp short shadows.`
2. **主体写到材质与工艺痕迹**：不写"毛绒狐狸"，写 `long-staple mohair-type plush`、`hand-stuffed so its silhouette is slightly lumpy`、`single fibres catching the light ... as a bright hairy halo`、`matted in patches where it has been handled`。形容词换成材料、损伤、光学反应。
3. **陪体逐个点名 + 方位**：`lower right`、`on the fox's tail`、`lower left`；可用 `the scene is populated rather than empty` 显式要求不留白。数量、顺序、位置都要具体。
4. **平面图形层单独写**：`Thin white line doodles are drawn flat over the blue: four small four-point stars ... all in a loose dry hand-drawn stroke.`
5. **画面文字逐字加英文双引号**，连同位置、材质、字形、印刷痕迹一起写：`the word "MINIMAX" ... reads as thick felted wool`、`a heavy bold sans-serif logotype reads "TEXT TO IMAGE" ... tracked wide across almost the full width`。要画面上出现的字必须逐字给出，描述性说法（"a short line under each step"）会变成乱编的假字。
6. **结尾正向硬约束**：`soft matte material rather than glossy plastic`、`no specular shine`、`light is bright and even with soft shadows`。官方案例里那句 `All lettering is English only, with no Chinese characters anywhere on the poster` **只是狐狸海报这一张图的本次约束，不是通则**：官方 Edit PE 规范明确写 *For newly authored requested copy, use the user's requested language*、*quoted ... text uses its required language and script*。所以用户要中文时，画面文字直接放中文原文（逐字、加引号），叙述仍全英文，结尾改成正向指定字形可读，如 `every visible character is a complete legible simplified Chinese glyph with even stroke weight and clean separations between characters`。模型的中文渲染能力官方未公布评测与案例，属实测项，不要预先断言行或不行。

### 通用硬规矩（两套模式都适用）

- 全篇**陈述成品**，不用祈使句，不写"请生成 / 画一只 / create"。
- **不写负面清单、禁用列表**。CFG 1 没有负面分支，禁令里的概念反而会被画出来；要排除什么，改成正向指定（`soft matte material rather than glossy plastic` 这种 `A rather than B` 是安全的）。
- 文字、数值、命名实体、左右上下顺序、主体数量原样保留；要求的内容必须"可见"，不能只"暗示"。
- 用世界知识当可见证据（工艺、材质、器械、单位、服装、建筑），不要写看不见的设定和 lore。
- 种完内容再谈风格；抽象情绪词一律换成具体可见线索。
- 主体数量按需求锁死，背景人群写成小剪影或图形纹理，不新增竞争主体。

### 先判断图像类型（来自官方 T2I PE 规范）

- **写实场景 / 照片**：优先主体身份、姿态、接触关系、尺度、环境、光线、镜头与介质、物理合理性。
- **信息类设计物**（海报、角色卡、产品板、网页、UI、图表、仪表盘、信息图、技术图、印刷页、包装、封面、多宫格）：要搭完整的**信息架构**，不是"一个摆着这些物体的场景"。先按阅读顺序划槽位（标题 / 副标题 / 主视觉 / 左栏 / 右侧栏 / 卡片行 / 图标组 / 图解主体 / 流程路径 / 图表区 / 公式框 / 爆炸视图 / 规格区 / 色卡 / 页脚 / 背景），每个主槽位至少写清以下中的三项：位置、可见文字或标签、具体视觉主体、功能或关系、材质/数据处理、层级与风格处理。**禁止**用 `icons` / `details` / `information` / `supporting graphics` / `annotations` 这类空词充数。
- 让成品"完整"：卡片、海报、信息图要补上合理的副标题、图例、单位、变量定义、尺寸标注、色卡、规格表、页脚提示等短标签，别写成大段散文。
- 多视图 / 流程图 / 图表：面板之间共用同一套清单与坐标；箭头要粗、有方向、不交叉、接到具名起止节点；宁可节点少而大，也不要一堆小引线。

### 画幅比例建议（跳过 PE 后由本技能补上）

PE 除了写 caption 还会顺手选一个比例，但**两个官方模板都没把这个比例接回尺寸**，所以跳过 PE 后必须由本技能给出建议、用户自己在 `ResolutionSelector` 里选。允许的十档：`1:1`、`5:4`、`4:3`、`3:2`、`16:9`、`21:9`、`4:5`、`3:4`、`2:3`、`9:16`。

优先级：`显式指定画布 > 交付物形态 > 主体构图 > 最小补全`。海报/封面/手机壁纸偏竖，幻灯片/横幅偏横，社交方图/图标/头像偏方；单个主体不要被泛泛的"森林、天空、电影感"带成横幅；`portrait` / `cinematic` / `wide-angle` / `photorealistic` 这些词**不决定**朝向。证据弱时默认 1:1 或中等比例。比例一旦锁定，后面补的细节不许反过来改变它。

## 3. Edit 图像编辑：三段式 caption

用户给的短指令要按官方 38,449 字符规范（见 `references/PE规范_图像编辑.txt`）展开成**一整段连续英文**。三个逻辑部分按序排列，不写标题、不写项目符号、不写"Define / Let / Section 1"这类结构命令。

**Part 1 · 定义 `<Subject N>`**

- 只给"在成品里仍然可见 / 可追溯 / 被借用了某个属性"的源元素编号；每个定义必须写明 `<Picture N>` 来源 + 足以唯一识别的可见线索。
- 定义要简洁，详细外观留到后面；但**可读文字、表格数据、图表数值、界面文字必须在这里逐字抄一次**，保留原语言、原顺序、原标点，不猜、不修、不翻译、不归一化。
- 逐张图点名，禁用"参考图们 / 所有输入 / 上一张图"这类含糊指代；同一个人在多图里共用一个编号，不同身份分开编号。
- 按"关系范围"决定粒度，别为了凑数把一个人硬拆成脸、头发、手、每件衣服、每个配饰；但独立被移动、改色、改姿势、替换、当捐赠体的部件要能单独寻址。官方列了 15 类：实体、场景/背景、属性/风格、跨图共享元素、多形态参考、含数据的图表/表格/文档、多行文字、孤立文字/水印、局部区域、构图/布局、色彩/光照、姿态/动作、标志/图标、嵌入缩略图、局部裁切。这是**类型全集不是配额**，用得上才定义。
- 全新内容不编号；被完全移除且不再复用的元素也不编号。

**Part 2 · 目标总览 + 每个 Subject 一句关系**

- 一句 `The target image ...` 开头，只做总览，不写成第二遍详细 caption。
- 之后每个 Subject **各占一个独立从句**，四种关系选一：`fully preserved` / `partially preserved` / `attribute transfer` / `weak reference`。
- `fully preserved` 只能用固定短句 `<Subject N> is fully preserved.`，不合并、不加解释、不加外观描述。只要该范围内有任何属性变了（位置、朝向、数量、拓扑、角色、姿态、表情、服装、颜色、材质、光照、新阴影或倒影），就必须降级为 `partially preserved`。
- `partially preserved` 写明"保留哪些类别 / 改变哪些类别"，给出具体的前后关系，不要重渲染保留部分的外观。
- `attribute transfer` 只搬指定属性，不捎带捐赠体的其他特征；`weak reference` 只借整体风格/色调/气氛/构图原则，明确说明新设计可以怎么变。

**Part 3 · 只写变化与新增**

- 这是"视觉增量"，不是给整张图重新写一遍 T2I caption。写：变化后属性的最终外观、全新引入的人/物/文字/环境/面板/效果、移除后露出的正向新内容，以及尺度、朝向、接触、遮挡、透视、深度、阴影、反射、材质响应、解剖支撑、取景等整合后果。
- 新内容反而要写足、写具体，允许在新增范围内合理想象；但**已 `fully preserved` 的 Subject 后面一个字都不许再描写**，最多用裸 `<Subject N>` 当定位锚（如 `A new luminous pearl rests beside <Subject 2>.`），不许再给它加形容词、颜色、材质、位置、姿态。
- 不许为了"像一张完整 caption"去补没变的背景、人物、相机、光线、风格；没有变化就停笔，不灌水。
- 要求写出的文字/文案必须写完整成品，不能写"一段介绍文字"这种占位描述，也不能把结果推给下游模型补。画面上的文字与纯文本交付物要分清去向：只有前者才描述排版位置。

### 编辑模式的字面规则

- 叙述与关系句全英文；要原样出现在画面上的文字、用户指定文字、新写的文案，用**单引号**包住，保留原语言与标点，多行内容按阅读顺序写成一行行的引号串，另用文字说明换行与排版，不插入真换行。
- 网格/多宫格必须写明行列数：`2 rows and 3 columns` 或标明哪个数是行，禁止只写 `2 x 3`；单元内容按从上到下、从左到右描述，点明变化落在第几行第几列。
- 精确匹配参考色时，用定义好的颜色 Subject 指明落到目标哪个载体上，不要换成猜的色名或 RGB 值。
- 描述可见表情，别断言不可见的内心活动。

## 4. 官方案例（可直接改）

**案例 A · 毛绒狐狸玩具包装海报**：完整 3308 字符原文在 `references/案例_毛绒狐狸海报.txt`。它是 PE 关闭时官方手写的满分卷，证明"手写长 caption + 关 PE"就是官方支持的正路。套到自己的题材时按六层骨架换内容，例如机甲海报：

`The image is a key-art poster built around a battered 80-meter jaeger wading through a storm-lit sea, in a cold steel-blue and sodium-orange palette, with lightning from the upper left and hard rim light on wet armor. The left shoulder plate is pitted and salt-streaked, its reactor vent glowing through a cracked housing ...`

**案例 B · 黄色出租车换冰淇淋车**（官方唯一的用户短指令范例）：

`Replace the vintage yellow taxi in <Picture 1> with a pastel pink ice-cream truck with a scalloped awning and a glowing service window, sitting in the same side profile at the curb.`

黄金结构 = 动作动词 + `<Picture N>` 定位 + 新对象三四个可渲染细节 + 一句"保持不变"的锚。改换装可直接套：

`Replace the gray trench coat in <Picture 1> with a soaked black leather jacket with a high collar and a torn left sleeve, keeping the same three-quarter pose, rain direction and neon sign behind her unchanged.`

**案例 C · PE 规范里的正反例**（教"别重复描写保留内容"）：

正确：`The black horse in <Picture 1> is <Subject 1>. The target image shows <Subject 1> beside a newly added luminous pearl. <Subject 1> is fully preserved. The pearl emits a cool glow onto the ground beside <Subject 1>.`

错误：在 `<Subject 1> is fully preserved.` 之后又补一句 `<Subject 1> is a muscular black horse with segmented dark armor and a long mane.`——把已保留内容重新 caption 一遍，会稀释编辑指令。

## 5. 工作流对接：跳过 PE 会不会有影响

**结论：零影响，放心关。** 逐条依据（已核过两个 json 的实际连线）：

- `TextGenerateV2` 输出的是一个 JSON 字符串，形如 `{"expanded_caption":"...","aspect_ratio":"16:9"}`。`JsonExtractString` 的作用**仅仅是**把 `expanded_caption` 这个键的值抠出来，否则整坨 JSON（含键名、引号、括号）会被当成画面内容送进文本编码器，画面里可能冒出 JSON 字样。它不改写、不润色、不做任何质量处理。
- `ComfySwitchNode` 有两个字符串输入：输入 0 = 用户原始 prompt，输入 1 = PE 扩写后的 caption，由 `Enable PE?` 布尔决定取哪一路。默认 False → 取输入 0。ComfyUI 惰性求值，**开关为 False 时整条 PE 分支不执行**，9B 模型不会被加载，这正是省时间的来源。
- 两个模板的 `JsonExtractString` 都**只配置了 `expanded_caption` 一个键**，PE 输出里的 `aspect_ratio` / `target_aspect_ratio` 根本没被提取，也没有任何连线接到尺寸上。文生图尺寸来自 `ResolutionSelector`（4MP 起步），编辑尺寸来自 `GetImageSize`（输入图先按 4MP 缩放、对齐 32 倍数）。所以跳过 PE 唯一"丢掉"的只是没人帮你顺手建议画幅比例——由本技能第 2 节的优先级补上即可。
- 因此本技能的产物直接粘进 `MiniMaxH3ImageConditioning` 的 prompt 框（文生图是子图上的 `prompt` 输入，编辑是 `user_prompt` 节点），`Enable PE?` / `enable_PE` 保持 False。

**其他对接要点**：6 steps / CFG 1 / euler / simple / 无负向是 checkpoint 写死的，不要调；多参考图要同时接到 `Generate Text`（PE 用，关掉时无所谓）和 `MiniMaxH3ImageConditioning`，`<Picture N>` 按接入顺序编号，`image_1` 是被编辑的那张，VAE 必须接上否则参考图只过文本编码器、不过 latent；权重文件大小不等于运行时显存占用——`Model Links` 便签标的 21 GB / 25.28 GB / 7.34 GB / 1.17 GB 是磁盘上 safetensors 的下载体积，不是需要同时驻留显存的量，ComfyUI 会按层加载并 offload。**实测记录（2026-11-12）：在 8GB RTX 4060 Laptop、`--lowvram` 等参数下，4MP / 16MP / 约 33MP 级均可生成且速度不慢；权重文件大小不能用来推断运行时能否跑得动。** 云端 / Partner Nodes / API 是可选方案，但不是本机必需；关掉 PE 还能整份省掉那 7 GB 模型。具体哪些层常驻、16MP 档的显存峰值未实测，不做推断。

### 分辨率口径（官方三处原文，别混为一谈）

- **两个模板的 `Note: size` 便签**：原话 *MiniMax H3 Image doesn't work well in low resolution*、*The effective working range of MiniMax-H3-Image is about 4 MP to 20 MP, and it generally gives the best results at around 16 MP.* 这是**效果范围**，不是技术硬上限。
- **ComfyUI 官方博客（2026-11-10）**：称原生输出 up to `4096×4096`，并列出这些尺寸是**直接生成、不是放大上去的**：1:1 `4096x4096`、4:3/3:4 `4736x3552` / `3552x4736`、3:2/2:3 `5024x3360` / `3360x5024`、16:9/9:16 `5472x3072` / `3072x5472`、21:9 `6272x2688`（最大单边 6272）。这些都在 16MP 档，也是便签里那张表。
- **MiniMax API `Image Generation Guide`（唯一明确的硬限制）**：输出面积上限 **20,000,000 像素**，`size` 的宽×高必须落在 655,360–20,000,000 之间，宽高比 1:3–3:1（含端点），超出直接返回 400，且 *the size is never scaled or rounded*。`area` 档位 `1K`/`2K`/`4K` 分别是 1024² / 2048² / 4096²，默认 4K；API 的 4K 表另含 3:1 `7104x2368`。参考图单边 [128, 8192] px、长短边比 ≤ 4:1、1–16 张。prompt ≤ 32000 字符，关 PE 时仅前约 4096 tokens 生效。
- **模板默认其实只有 4MP**：T2I 的 `ResolutionSelector` 参数是 `1:1 (Square) / 4 / 32`（4MP、按 32 倍数对齐）；`MiniMaxH3ImageConditioning` 宽高留 0 自动时，T2I 出 `2048x2048`。Edit 模板先用 `scale total pixels = 4` 把输入图放到 4MP，再 `scale to multiple = 32`。所以 4MP 是省显存的起点，**不是能力上限**。
- 三处都按**总像素**算，官方没有单列「单边最大多少像素」。给比例建议时可顺带报对应尺寸，但**不要让用户去调 `ResolutionSelector` 往上加**：官方 T2I 模板顶层 node 14 的 `ResolutionSelector` widgets 为 `["1:1 (Square)", 4, 32]`，第二个 MP 参数**封顶 16.00**（实测记录 2026-11-12），16MP 档就是这个选择器能给的最大值。官方表把 `5024x3360` 等五档叫「16MP」，实际都是 16.8MP 左右，16.00 是名义档位值。
- **要超过 16MP 必须绕过这个 UI 控件**（已核 t2i 模板实际连线）：顶层 link 41/42 把 `ResolutionSelector` 的 width/height 接到子图入口 slot 2/3，子图内部 link 36/37 再从入口 `-10` 接到 `MiniMaxH3ImageConditioning`（子图 node 5）的 width/height，**该节点自带的 `3104/3104` widget 值被这两根线覆盖**。做法：双击进入子图 → 断开 conditioning 节点 width/height 两个输入上的线 → 手填目标宽高（`step=32`、单维 `max=16384`、无面积 cap），顶层选择器留着不管即可；或顶层删掉 link 41/42，改用两个 INT 常量节点分别接回子图的 width/height 输入。两种都绕开了 16MP 封顶。
- **本地开源权重没有面积硬限制**（已核 `Comfy-Org/ComfyUI` master 的 `comfy_extras/nodes_minimax_h3.py`）：`MiniMaxH3ImageConditioning` 的 width/height 声明为 `default=0, min=0, max=nodes.MAX_RESOLUTION, step=32`（`CANVAS_MULTIPLE = 32`），execute 里**没有面积 cap、没有 20MP 字面量或检查**；`nodes.py` 里 `MAX_RESOLUTION=16384` 是唯一代码级单维上限。输出 latent 为 `height // 16, width // 16`（VAE 16× 下采样、24 通道）。因此 **20MP 是服务端业务上限 + 官方质量有效范围，不是本地天花板**；超过它不报错，但官方不保证质量（超出调校范围），显存与时间随 latent 格数上涨。`width/height=0` 是 auto：无参考图时 2048×2048，有参考图时短边落在 1024–2048 并按 32 对齐。
- 往上试的阶梯（保持 3:2、32 倍数）：`5024x3360` 16.88MP（官方推荐档，已实测跑通）→ `5472x3648` 19.96MP（20MP 内最后一档）→ `5760x3840` 22.12MP → `6144x4096` 25.17MP → `6912x4608` 31.85MP。对应 latent 格数 314x210 / 342x228 / 360x240 / 384x256 / 432x288。别填非 32 倍数（`// 16` 会截掉余数）。**实测记录（2026-11-12）：8K 级别（约 33MP，精确尺寸未确认）在同一台 8GB 4060 上跑通**，说明官方 20MP 有效范围之外仍可生成；更高档位能否生成由实测决定，不要按像素量预设上限。

## 6. 交付格式铁律

- 最终只给**一段完整英文 caption**，放在单个 `text` 代码块里，一键全选复制即可粘进 prompt 框。
- 代码块内不插小标题、不插中文注解、不插项目符号、不留空行、不放占位符、不给半成品模板、不发增量补丁。用户要的是成品，不是让他自己填的骨架。
- 中文说明（比例建议、参考图编号提醒、注意事项）一律放在代码块**外面**，简短给，别混进 caption。
- 用户用中文提需求时，由本技能完成翻译与扩写，不要求用户自己先写英文。
- 一次只给一版最优稿；用户要求对比时才给多个版本，并各自独立成块。

### 交付长这样（格式示意，非官方原文）

```text
The image is a risograph-printed poster for an independent bookshop in teal and coral ink on off-white paper, lit evenly from the upper left with soft short shadows. At the top, large bold sans-serif letters read "THE LANTERN ROOM" in teal, with faint fibre texture and slightly uneven ink edges; directly beneath, smaller text reads "Used Books, Maps and Records" in the same coral. In the center, a flat illustration of a tall bookshelf holds a glowing paper lantern in front of it, with a sleeping cat curled on the lowest shelf and three felt daisies on thin wire stems standing at the lower right. Along the bottom, one line reads "Open late every Friday, 14 Harbor Lane", tracked wide across almost the full width. Visible grain and a slight misregistration between the two inks cover the whole sheet, the paper reads as matte fibre rather than glossy plastic, and the lettering is the only text on the sheet.
```

中文说明放在代码块外：上面就是一整段、无小标题、无空行的成品；比例建议另起一句给用户，不要塞进 caption。

## 7. 交稿前自检

- [ ] 判对模式了吗：有没有参考图，走的是 T2I 六层还是 Edit 三段式
- [ ] 是不是一整段连续英文，没有字段、没有视频 H3 的 `[Shot N]` / `<d>` / `overall_soundscape`
- [ ] 有没有负面清单、禁令句、"请生成"式祈使句
- [ ] 画面文字是否逐字给出并加了引号；空词（icons / details）是否换成具体内容
- [ ] 中文用例有没有误套 `All lettering is English only`；中文是否只出现在引号内、叙述保持全英文
- [ ] 主体材质、方位、数量、光线方向是否具体到可渲染
- [ ] 编辑稿里 fully preserved 的 Subject 后面有没有被偷偷重新描写
- [ ] 比例是否给了建议；网格是否写明 rows / columns
- [ ] 代码块内是否干净（除引号里的画面文字外无中文、无标题、无空行）

## 8. 官方原文索引

| 文件 | 内容 | 字数 |
|---|---|---|
| `references/PE规范_文生图.txt` | 官方 T2I PE 任务提示词（含类型判断、比例优先级、信息架构、自检） | 15,823 |
| `references/PE规范_图像编辑.txt` | 官方 Edit PE 任务提示词（三段式、15 类 Subject、四种关系、不重复规则） | 38,449 |
| `references/案例_毛绒狐狸海报.txt` | 官方手写长 caption 范例 | 3,308 |
| `references/案例_系统提示与编辑指令.txt` | 两份 system_prompt + 出租车短指令 | 924 |

来源：ComfyUI 官方 workflow_templates 的 `image_minimax_h3_image_t2i.json` 与 `image_minimax_h3_image_edit.json`（模板管理器里可直接加载）。上面四份文件是从这两个模板里**逐字符导出**的官方原文，本包已自带，运行时不需要再找原始 json，也不需要联网。另外可参考 ComfyUI 官方文档的 H3 Prompt Guide（那是**视频**模型，别混）、MiniMax API 平台 Image Generation Guide、HF `MiniMaxAI/MiniMax-H3-Image-PE`。
