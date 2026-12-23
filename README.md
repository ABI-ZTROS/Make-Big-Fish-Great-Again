<p align="center">
  <!-- [LOGO] 品牌 Banner 示意图，待后期补齐 -->
</p>

<p align="center">
  <code>[绿] 零运行时依赖</code>
  <code>[绿] 免构建 · 纯 ESM</code>
  <code>[蓝] DSH 1.9.0 实测</code>
  <code>[紫] Cordis 插件</code>
  <br/>
  <code>[橙] 7 档齿轮</code>
  <code>[红] 4 道动态刹车</code>
  <code>[红] +1 会话报废熔断</code>
  <code>[蓝] 16 条硬约束</code>
  <code>[灰] v1.1.0 · MIT</code>
</p>

<p align="center">
  <strong>Make Big Fish Great Again —— 给 DeepSeek Harness 的 token 档位控制与实时 CoT 刹车。它不止往提示词里灌祈使句，它盯着每一条推理、记账、在下一轮把话塞回模型嘴里；塞不进去的时候，它直接把嘴闭上。</strong>
</p>

## ✨ 核心亮点

- 🎚️ **七档 token 消耗齿轮** —— `conservative` / `moderate` / `slightly-aggressive` / `quite-aggressive` / `insane` / `heavy-engineering` / `auto`，从「一句话交差」到「工程级全交付」都是可拨的旋钮，不再靠用户临时打字「简单回答」。
- 🤖 **全自动档位（`auto`）** —— 把方向盘交给模型，但强制它每回合先声明档位、再按自己声明的强度执行。被迫先开口，就被自己的话锚住。
- 🛑 **四道实时 CoT 刹车** —— 抽风重锚 / 权限墙强制提问 / 重读拦截 / 伪调用纠正，全部由 `session/event` 与 `llm/stream` 实时驱动，命中即在下一次装配注入纠偏，而不是写完就不管。
- 🧯 **第五道防线：会话报废熔断** —— 当上下文被伪造的工具结果污染到 Prompt 救不回来时，直接短路 `llm/stream`（模型一次都不跑）、弹出全屏血红警示，把 token 燃烧和上下文污染一起踩停。
- 🔍 **伪调用检测覆盖「假工具结果」** —— 不只认 `<invoke>`，还认 `<toolresult>` / `<function_results>` / `<function_calls>`，并且把伪调用标记里出现的**未注册工具名**（`ToolSearch`、`client_pwsh` 之类）判为伪造。
- 📏 **16 条硬约束** —— 以独立系统级 section 注入，优先级高于任何齿轮文案；11 条工程纪律 + 5 条对证实测病症的补丁，每一条背后都有一个被量化过的失败模式。
- 📒 **全存档 token 记录** —— 注册 `sessionProjections` 会话投影，折叠完整事件日志；优先取模型真实上报的 `usage`，缺失时回退字符估算并**诚实标注来源**。
- 🔐 **高危档位人类门禁** —— `insane` / `heavy-engineering` 是人工专属，需要 notice 版本 + 确认词 `ENABLE_MAX` + **宿主自己签发的 challenge** + 10 分钟 TTL，光点一下 UI 不算授权。
- 🐟 **战绩系统** —— 每次真实拦截都记账，包装成七级段位（滚木 → 鲸鱼克星）。**数字是真的，说法是烂的。**
- 📦 **零运行时依赖 / 免构建** —— 没有 zod、没有 build 步骤、没有 postinstall。一个 `lib/index.js` + 一个 `lib/client.js`，装完即用。

## 🎯 三大核心功能

### 🎚️ 七档 token 消耗齿轮

同一段任务，有人要一句话答案，有人要一份能过评审的交付文档。市面上的做法是让用户每次手打「简短回答」或「详细一点」——这是一次性指令，下一轮就失效了。MBFGA 把它做成**会话级持久状态**：选定一档，此后每次装配都带上该档的行为条款，直到你改。

**功能要点**

- **六档手动强度**：`conservative`（不推理不罗列，一个动作就停）→ `moderate`（结论在前、理由简短）→ `slightly-aggressive`（摊开步骤与取舍）→ `quite-aggressive`（穷尽选项空间、用工具证伪自己）→ `insane`（完整推理树，每条死路都走一遍）→ `heavy-engineering`（需求、设计、实现、测试、验证全交付）
- **第七档 `auto`（全自动）**：Agent 每轮自行判级，但**必须先声明**——首行 `档位: <中文> (<id>)`，然后整轮按该强度执行。声明与执行不一致即为违约
- **档位作用域三级**：全局默认档（profile 配置的 `defaultGear`）→ 会话档（`POST /set`）→ Prompt 覆盖（`POST /override`，可热改文案、可一键回滚）
- **宿主 Prompt 分区注入**：齿轮正文以 `mbfga:gear`（order 20050）独立 section 注入，不污染其它插件；`/preview?gear=` 可 dry-run 预览「如果现在注入会长什么样」，**不动任何会话状态**
- **高风险档的人类门禁**：`insane` / `heavy-engineering` 走完整授权链 —— UI 展示 notice 版本 → 倒计时走完才能输入确认词 `ENABLE_MAX` → 宿主校验 `noticeVersion` + `confirmWord` + **自己签发的 challenge**（`<sid>:ENABLE_MAX:mbfga:<startedAt>`）→ 默认 10 分钟过期，过期即停止注入
- **无限授权的二级免责**：可选「无时间限制」，但宿主强制校验 `disclaimerAccepted=true`，缺失即 403 拒绝
- **Agent 越权拦截**：`mbfga_set_gear` 工具路径无法激活高危档（无人类授权凭据），只有 UI + challenge 才能；非全自动状态下 Agent 也不能自跳 `auto`
- **档位分布总览**：`/health` 的 `gearDistribution` 给出各档会话数、高危数、全自动数，一眼看清风险与消耗分布

> 📷 齿轮选择器位于会话头部，高危授权弹窗位于设置页，暂无独立截图。

**差异化亮点**

大多数「输出长度控制」是一句话的提示词，模型读完就忘。MBFGA 把档位做成**宿主级状态 + 独立 prompt section + 服务端凭据校验**三件套：状态持久（`/reload` 保存、重启恢复）、注入隔离（不与其他插件抢正文）、授权可验证（challenge 由宿主签发，UI 上点一下伪造不出来）。全自动档更进一步：它不替模型选强度，而是**逼模型先说出选择**——声明即承诺，含糊其辞的空间被压成零。

### 🛑 四道实时 CoT 刹车

这是 MBFGA 与「长 prompt 注入派」的分界线。它订阅 DSH 的 `session/event`，把每一条推理、每一次工具调用都过一遍，攒成每会话的实时指标；超阈值就在**下一次 prompt 装配**注入一段强制纠偏。

**功能要点**

- **刹车一 · 抽风重锚 `[MBFGA RE-ANCHOR]`**：统计「抽风密度」= 怀疑词（等等/再确认/不确定/hmm/actually/but wait…）+ 两难词（也许/或者/试试/maybe/perhaps/alternatively…，权重 `0.6`）。在累计 **1500 字符**以上的推理窗口里，每千字符权重和超过 **0.8** 即触发，冷却 **60s**。另有第二道触发：**短块连发** —— 400 字符内堆 ≥2 个抽风词、连续 **3** 次（累计 ≥600 字符）也触发，专治「也许 A。或者 B。或者不依赖 UI 试试」这种真实形状
- **刹车二 · 权限墙强制提问 `[MBFGA PRIVILEGE WALL]`**：同一条推理里同时出现「权限墙」（Access denied / 需要管理员 / 拒绝访问）与「提权手段」（runas / RunAs / UAC bypass / schtasks / takeown），立刻在下轮注入硬拦截：禁止一切自提权路线，**必须立刻调用提问工具**，并给出三个具体选项（杀 DSH 以管理员重启 / 用户手动执行 / 改免特权等价方案）
- **刹车三 · 重读拦截 `[MBFGA READ-ONCE]`**：宿主逐个路径统计 read 次数，同一文件超过 **6 次**即在下轮注入：同一文件最多读一次、要定位用 grep 精确取行、读完立刻写 `PROVEN: <事实> at <文件:行>`，**为「刷新记忆」而重读被明令禁止**
- **刹车四 · 伪调用纠正 `[MBFGA NO-FAKE-CALL]`**：监听 LLM 流，逐字符扫**两族标记**（伪调用块 + 伪工具结果）。命中即标记该会话，下一轮装配注入「你上一轮把工具调用写成了文本，那个动作算失败，现在就重新以原生调用发起」
- **两族标记全覆盖**：`<invoke>` `</invoke>` `<parameter>` `</parameter>` `|` `<toolresult>` `<function_results>` `<function_calls>` `<function_call>` `<tool_call>` `|` 行首 `call`
- **未注册工具名判定**：从伪调用标记里抽 `<name>` / `<tool_name>` / `name=`，**若不在本回合 `options.tools` 注册表里即计为伪造**。`ToolSearch`、`client_pwsh`、`client_read` 这些名字在真实工具表里一个都不存在 → 判定命中；而 `pwsh` 这类注册名出现在标记里不误报
- **四道刹车可独立开关**：`/brakes` 支持逐项启停，检测计数、注入次数、待纠正会话全部可观测（`/protocol`、`/meter`）
- **检测→纠正闭环**：不是报告完就算，检测结果直接回灌到自己的刹车管道；这是它比「只报告」的插件多走的那一步

> 📷 刹车命中时会在下一轮装配注入纠偏段，并在轮末追加一行本地自检页脚（示例见上文）。

**差异化亮点**

抽风重锚的两个阈值不是拍脑袋定的：`1500/0.8/0.6/60s/3/600` 这组参数来自对真实长会话 CoT 的密度分析 —— 重述 340 次、废话 376 次、模糊措辞 261 次、反复权衡 215 次。短块连发那条是专门补的：纯密度统计会漏掉「碎句高频」这种形态，因为每块都很短，摊到千字符密度反而低。伪调用那一族更直接：一次真实事故里模型没发原生调用，而是把**整段伪造的工具往返**（`<toolresult>` 包 `<function_results>` 包 `<name>ToolSearch</name>`，后面再跟 `<function_calls>`）写进正文，旧正则只认 `<invoke>`，于是报「伪调用=无」。现在这一族补齐，且加了「未注册工具名」这条路——**名字对不上注册表，就是伪造**。

### 🧯 第五道防线：会话报废熔断（rot guard）

四道刹车都是「下一轮纠正」。但有一类故障**纠正不了**：上下文里已经堆满伪造的工具结果，模型把它们当成事实继续推理 —— 再加多少次纠偏提示都是在垃圾上盖楼。所以 1.1.0 加了熔断。

**功能要点**

- **会话级风险评分（0–100）**：伪调用回合 **+45**（该会话首次）/ **+25**（之后每次）；`unknown tool` 失败结果 **+15**（每次）
- **两级阈值**：**≥30 → `warn`**（记账、UI 可见、仍正常放行）；**≥70 → `condemned`**（判定报废）
- **condemned 后短路**：该会话的下一次 `llm/stream` **直接返回终止流** —— `next()` 不再被调用，模型一次都不跑，流里只有一段终止说明 + `finish` 收尾
- **对话内警告**：终止说明以 ` ```math ` 围栏（DSH 的 KaTeX 管线）渲染成血红色 `#8B0000` 加粗斜体，五行逐条，含风险分、阈值、触发依据
- **浏览器端血红弹窗**：客户端每 3 秒轮询 `/mbfga/api/rot`，`condemned` 时通过 `createPortal` 挂到 `document.body` 弹全屏 `alertdialog`（深血红底 + 亮红边），标题逐字为「很抱歉,此对话由于AI幻觉或Prompt投毒导致了难以纠正的灾难性调用问题,MakeBigFishGreatAgain已经终止此对话.」
- **三段结构化说明**：`发生了什么:` 自动填入具体原因（伪调用回合数 + 涉及的不存在工具名 + unknown tool 次数）、真实安全值（阈值 70）、`我可以做什么:` 给出当前会话 ID 供新对话诊断
- **四个可操作按钮**：▸ 技术明细（展开 `+45/+25/+15` 逐条依据）｜ 复制诊断文本 ｜ 复制新对话开场白（预填「请诊断会话 `<id>` 的灾难性工具调用故障…」）｜ 恢复此会话（`POST /rot {action:'revive'}` 清零）
- **可独立关闭**：`/brakes` 里有 `rotGuard` 开关；想保留记账但不要熔断，关掉即可
- **审计留痕**：每次判定报废落一条 `session-condemned` 审计事件，含分数与最近四条依据

![会话报废熔断弹窗实拍](docs/preview-rot-guard.png)

<p align="center">
  <small>▲ 真实截图（1920×1200 原图，未美化）：模型连续两轮把工具调用写成文本并伪造工具返回，
  风险分 45 → 70 越过安全线，熔断短路 llm/stream 并弹出此警示。</small>
</p>

**差异化亮点**

业界对「对话已经坏了」的处理基本是两种：视而不见，或者提示用户「可以试试开新会话」。前者继续烧 token，后者把判断责任推给用户。MBFGA 的做法是**给出可量化的判定 + 强制止损 + 保留人的最终决定权**：分数透明（每条依据都列出来）、动作明确（模型真的不再跑）、退路给足（revive 按钮 + 开场白复制）。熔断的设计前提写在这里：**有些对话该放弃，而不是该抢救**。继续往污染上下文里灌 prompt，花的是你的 token，坏的是你的判断。

## ⚡ 四大重要功能

| **📏 16 条硬约束** | **📒 全存档 token 记录** |
|---|---|
| 以 `mbfga:hard-rules`（order 20060）独立系统级 section 注入，开头即声明「覆盖齿轮段落里任何更宽松的措辞」——即使某个齿轮正文被 `/override` 改成瞎写，硬约束仍然生效。11 条工程纪律 + 5 条对证实测病症的补丁：执行链 / 因果链 / 返回链 / 真实性 / 针对性 / 严谨性 / 灵活性 / 工程性 / 理智性 / 去神圣化 / UI 设计，以及 **12 长任务反抽风**、**13 权限墙必提问**、**14 表达不清必提问**、**15 读完即决断**、**16 证据即决断**。 | 注册 `sessionProjections` 会话投影（与 DSH 自己的 sessionStats 同一条链路），折叠**完整事件日志** —— 历史会话与实时会话同一套逻辑。优先取模型真实上报的 `usage.inputTokens` / `usage.outputTokens`；反代或自定义 API 不上报时回退字符估算（`3.5` 字符/token 启发式）并**标注来源**。每会话一张卡片可展开到消息级；通过 `onChanged` 实时刷新，无需手动点。**真金白银以 API 账单为准，我们只做记录与估算，不冒充账本。** |
| - 每个约束都有对应的「治什么」一句话<br/>- 第 1-3 条专治「参数没传过来却当作传过来了」<br/>- 第 5 条禁大范围读（幻觉温床）<br/>- 第 9 条禁拟声、禁 CoT 自讼<br/>- 第 12-16 条是实测驱动补丁，不是凭空想的<br/>- 与四道刹车**互为表里**：硬约束是「始终生效」的静态条款，刹车是「命中才注入」的动态干预 | - 消息 ring 保留 60 条，逐条记 token 与来源<br/>- `/meter` 给出全会话汇总 + CoT 抽风遥测<br/>- 缺失服务时降级为纯字符估算，不报错、不阻断<br/>- `/health` 的 `optionalServices` 如实报告本机缺哪一项<br/>- 与 DSH 自己的统计**不抢数据源**，各算各的<br/>- 注入字符量与组装轮次也一并记账 |

<br/>

| **🔐 调用协议治理** | **🐟 战绩系统 + 运维仪表盘** |
|---|---|
| `mbfga:protocol`（order 20070）独立 section 只规定**怎么调**、不管**干多少**：每个动作必须是原生 `tool_calls`（写成文本 = 失败，不是完成）；参数必须是一个符合 schema 的 JSON 对象（不许占位符、不许 Markdown 包裹）；读用 read、写用 write/edit、找用 glob、搜用 grep（不许 shell 凑合）；没工具证据不许声称「文件已写」「测试通过」。并且**它真的会检查** —— 每轮末尾一行中文自检（面向用户、不进 prompt 因此零 token）：`[MBFGA] 本地自检：伪调用=无 标记数=0 原生工具调用=3 工具数=47 提问工具=有 goal工具=有`。 | 每次刹车真实命中都记一笔战绩，包装成七级段位：**滚木**（0，空气）→ 初出茅庐（1）→ 摸鱼学徒（5）→ 摸鱼稽查员（15）→ 摸鱼提督（30）→ 白饭守护者（60）→ 鲸鱼克星（120）。命中时随机播报一句烂梗（「写了个假的工具调用就想混过去？中奖。」）。另配一组运维端点：`/health` 档位分布 + 刹车状态 + 熔断统计 · `/meter` token 与 CoT 遥测 · `/rot` 风险快照与 revive · `/brakes` 五道刹车开关 · `/preview` dry-run · `/override` + `/override-revert` 热改文案与回滚 · `/audit` + `/audit-export` JSONL 落盘导出 · `/panic` 紧急停注入 · `/reload` 保存状态。 |
| - 层分离原则写进条款：system prompt / skill / tool / plugin / MCP / slash command 是不同层，不许混淆<br/>- 参数格式条款防止「"..." 占位符」上线<br/>- 结果读取条款防止「没看结果就宣称成功」<br/>- 发送前扫草稿：发现伪调用就删掉改原生调用<br/>- 伪调用检测结果直接回灌刹车管道（检测 → 纠正闭环） | - 战绩是**纯展示层**，不影响任何刹车判据<br/>- 梗出处：DeepSeek 娘 / 蓝色大肥鱼 / 鲸鱼娘 民间二创设定（爱吃白饭、上班摸鱼）<br/>- 配置填错档位不静默回退：落审计 + `lastError` + `/health` 的 `configIssue`<br/>- `/panic` 同时接受 GET，UI 挂了也能用一条 URL 停掉注入<br/>- 审计 JSONL 可导出，便于事后复盘 |

## 🧱 基础设施模块

这些模块不直接产出业务价值，但让上面 7 个功能「稳稳跑起来」。

| 模块 | 角色 | 关键能力 | 备注 |
|---|---|---|---|
| **🔌 跨版本服务探测** | 兼容基础设施 | `inject` 只强依赖 `tools` / `webServer` / `systemPrompt` 三项；`sessionProjections` 与 `llm` 用 `ctx.get(name, false)` 运行时探测，缺失即降级而非罢工 | Cordis 语义是「必需服务缺失 → 插件整体不加载」，所以只有真正离不开的三项写进 `inject` |
| **💾 状态持久化 `/reload`** | 可靠性基础设施 | 保存档位 / 授权 / 计量 / prompt 覆盖 / `autoChosen` / 注入开关到 `mbfga-state.json`（带 `ver` 字段），重启 DSH 后自动恢复；版本不匹配直接放弃恢复（不迁移、不猜测） | 宿主代码改不了热重载，但**状态可以不丢** —— 这是固定 URL ESM 下最接近热重载的体验 |
| **📝 审计落盘 JSONL** | 可观测基础设施 | 内存 ring + `mbfga-audit.jsonl` 双写；记录 set-high / consent-granted / consent-unlimited-granted / tool-set / override-set / brakes-updated / protocol-updated / config-invalid / session-condemned / state-restored 等事件 | `/audit` 查看、`/audit-export` 下载，适合事后复盘与责任追溯 |
| **🛡️ 失败兜底** | 稳定性基础设施 | 每个注入点与事件监听都包 try/catch 并记 `runtime.lastError`；任何异常都不允许打断 prompt 装配或事件流；`selfCheck` 记录 section / tool / server 是否真的注册成功 | 原则：**插件的错误不许变成用户的错误** |
| **🌐 i18n 双语文案** | 体验基础设施 | `locale/zh.json` + `locale/en.json` 各 40 条 UI 文案，`/locale` 端点下发，客户端启动时拉取并缓存 | 注入给模型的 prompt **全部英文**（中文 token 更贵），只有面向用户的页脚与弹窗是中文 |

## 🏗️ 架构全景

```
╔════════════════════════════════════════════════════════════════════════════════╗
║  DSH Host (Cordis)                                          ESM · 零运行时依赖   ║
║  ┌────────────────┐  ┌────────────────┐  ┌──────────────────────────────────┐  ║
║  │ systemPrompt   │  │     tools      │  │           webServer              │  ║
║  │   .section     │  │   .register    │  │      /mbfga/api/*  (27 端点)     │  ║
║  └───────┬────────┘  └───────┬────────┘  └────────────────┬─────────────────┘  ║
╚══════════╪═══════════════════╪════════════════════════════╪════════════════════════╝
           │                   │                            │
  ┌────────▼───────────────────▼────────┐        ┌──────────▼───────────┐
  │  Prompt 装配层（三个独立 section）    │        │  客户端 client.js     │
  │  mbfga:gear        order 20050       │        │  齿轮选择器 / 授权弹窗 │
  │  mbfga:hard-rules  order 20060       │        │  熔断血红弹窗(portal) │
  │  mbfga:protocol    order 20070       │        │  设置页仪表盘面板     │
  └────────────────┬─────────────────────┘        └──────────┬───────────┘
                   │  ▲                                       │ fetch
                   │  │ 下一次装配注入纠偏                      │
                   ▼  │                                       │
  ┌───────────────────┴───────────────────────────────────────▼───────────┐
  │  实时刹车管道                                                            │
  │  ctx.on("session/event")   → 推理块 / 工具调用 / tool/result 逐条过筛    │
  │  ctx.on("llm/stream")      → 流内文本扫描 + 页脚 + 熔断短路              │
  │                                                                         │
  │  ┌────────────┐ ┌────────────────┐ ┌───────────┐ ┌──────────────┐      │
  │  │ RE-ANCHOR  │ │ PRIVILEGE WALL │ │ READ-ONCE │ │ NO-FAKE-CALL │      │
  │  │ 抽风密度   │ │ 提权路线拦截   │ │ 重读阈值6 │ │ 两族标记+名字│      │
  │  └─────┬──────┘ └───────┬────────┘ └─────┬─────┘ └──────┬───────┘      │
  │        └────────────────┴────────────────┴───────────────┘              │
  │                                  │                                      │
  │                       ┌──────────▼───────────┐                          │
  │                       │  ROT GUARD 会话熔断   │  ≥30 warn / ≥70 condemn  │
  │                       │  45/25/15 风险计分    │  → 短路 llm/stream       │
  │                       └──────────────────────┘                          │
  └─────────────────────────────────────────────────────────────────────────┘
                    │                                    │
        ┌───────────▼──────────┐            ┌────────────▼────────────┐
        │  会话投影 sessionProj │            │  落盘状态 / 审计 JSONL   │
        │  token 记录（可选服务）│            │  /reload 恢复           │
        └──────────────────────┘            └─────────────────────────┘
```

## 🧰 技术栈矩阵

| 层级 | 关键依赖与技术 |
|------|----------------|
| **宿主层** | 纯 ESM 单文件 `lib/index.js`（约 120KB）· Cordis `apply(ctx, config)` 契约 · `export const inject` 服务声明 · `ctx.systemPrompt.section` / `ctx.tools.register` / `ctx.webServer.register` 三个标准扩展点 |
| **刹车层** | `ctx.on("session/event")` 逐事件过筛 · `ctx.on("llm/stream")` 瀑布式流包装（透传 chunk，异常原样冒泡）· 每会话 `cotStats` / `rot` 双 Map 状态机 · 冷却与窗口消费机制防刷屏 |
| **记录层** | `ctx.sessionProjections.register` 会话投影单元（可选）· stateVersion 1 · messages ring 60 · 真 `usage` 优先 + 字符估算回退（`3.5` 字符/token）并标注来源 |
| **客户端层** | 单文件 `lib/client.js`（约 63KB）· `window.__ModuleLoader__.load({ id, factory })` 包装 · `require("react")` 外部化 · `createPortal` 挂载全屏弹窗 · slot 注入 `conversation.session.header.actions` + `settings.section` |
| **质量层** | **18 个测试套件**（api / apply / auto_gear / compat / completeness / cot_reanchor / expiry_block / fish / high_gate / host_features / killswitch / logic / projection / protocol / reload_state / rot_guard / schema / smoke）· `node --check` 语法门 · 全部测试用假 `ctx` 驱动真实插件代码，不需要 DSH 运行、不需要任何依赖 |
| **分发层** | 零运行时依赖（`dependencies: {}`）· 免构建（`lib/` 直接可加载）· npm tarball 分发（约 65KB / 12 文件）· `engines.dsh: >=0.3.0` · MIT |

## 🚀 安装指南

### 前置条件

| 组件 | 版本 | 说明 |
|---|---|---|
| DeepSeek Harness | ≥ 0.3.0 | 已在 **1.9.0** 实测（`optionalServices: {sessionProjections: true, llm: true}`） |
| Node.js | ≥ 20 | 仅用于运行测试与 `npm pack`；插件本身由 DSH 加载，不需要 Node 常驻 |
| npm | ≥ 10 | 仅打包/安装时使用 |

### 步骤 1：安装

```bash
# 从 npm 安装（推荐，免构建、免 allowlist）
dsh plugin --profile desktop add mbfga

# 或从本地 tarball 安装（离线可用）
dsh plugin --profile desktop add ./mbfga-1.1.0.tgz
```

应用内也可以：Plugin Manager → Install bundle → 指向本包目录。

> **为什么不是从 git 装**：官方文档明确指出从 git 安装会取**源码而非构建产物**，且 pnpm ≥ 10 要求用户显式 allowlist `prepare` 脚本（等于授权在本机执行代码）。tarball / npm 两条路径都**不需要任何构建权限**。

### 步骤 2：配置默认档位（可选）

在 profile 的 patch 层：

```yaml
- id: mbfga
  name: mbfga
  config:
    defaultGear: moderate   # conservative | moderate | slightly-aggressive |
                            # quite-aggressive | insane | heavy-engineering | auto
```

档位 id 拼错不会静默回退到默认值 —— 它会落一条 `config-invalid` 审计、置 `runtime.lastError`、并在 `/health` 的 `configIssue` 里如实报出。

### 步骤 3：验证

```bash
# 语法门
node --check lib/index.js && node --check lib/client.js

# 全量测试（18 个套件）
for f in test/*.mjs; do node "$f" || exit 1; done

# 契约自检（模拟目录站校验）
node scripts/verify-bundle-contract.cjs
```

### ⚠️ 重要注意事项

1. **改宿主代码必须重启 DSH** —— `lib/index.js` 改动后不会热生效。DSH 用固定 URL 加载 ESM，模块缓存无法从内部失效（见 `dsh-hmr` 源码注释 "Loaded modules stay evaluated"）。改完先跑 `/reload` 保存状态，再重启，状态自动恢复。
2. **改客户端代码只需刷新页面** —— `lib/client.js` 由加载器负责，浏览器刷新即加载新版。
3. **改档位文案 / 刹车开关不用任何操作** —— 走 `/override` 与 `/brakes`，下一轮装配即生效。
4. **中文 prompt 更贵** —— 所以注入给模型的文本**全部英文**，只有面向用户的自检页脚和弹窗是中文。这不是偷懒，是 token 成本计算。
5. **`/panic` 的 GET 兜底** —— 如果 UI 崩了改不了设置，浏览器直接访问 `GET /mbfga/api/panic` 就能停掉全部注入（下一轮生效）。

## 📁 项目结构树

```
Make-Big-Fish-Great-Again/
├── package.json                       # v1.1.0 · 零依赖 · dsh.bundle + dsh.client 声明
├── cordis.patch.yml                   # bundle 挂载：插入 id=mbfga 行 + 默认档位配置
├── README.md                          # 你正在读的这个文件
├── CHANGELOG.md                       # 语义化版本变更记录
├── CONTRIBUTING.md                    # 开发约定：英文 prompt / 刹车可关闭 / 端点可观测 / 零依赖
├── RELEASE.md                         # 发布检查表：三家目录站硬性契约对照
├── LICENSE                            # MIT
├── icon.svg                           # 插件图标
│
├── lib/
│   ├── index.js                       # 宿主：齿轮 prompt · 16 条硬约束 · 四道刹车 · 熔断 ·
│   │                                  #       调用协议治理 · token 投影 · 27 个 API 端点
│   └── client.js                      # 客户端：齿轮选择器 · 高危授权弹窗 · 熔断血红弹窗 ·
│                                      #       设置页面板（宿主自检/档位管理/计量/审计）
│
├── locale/
│   ├── zh.json                        # 中文 UI 文案（40 条）
│   └── en.json                        # 英文 UI 文案（40 条）
│
├── test/                              # 18 个测试套件，零依赖、假 ctx 驱动真实插件
│   ├── api.mjs                        # 端点契约
│   ├── apply.mjs                      # 装配契约（section/tool/server 全注册）
│   ├── auto_gear.mjs                  # 全自动档与上报
│   ├── compat.mjs                     # 跨版本降级（缺可选服务仍能加载）
│   ├── completeness.mjs               # 功能完整性守卫
│   ├── cot_reanchor.mjs               # 抽风密度与短块连发触发
│   ├── expiry_block.mjs               # 高危授权 TTL 过期拦截
│   ├── fish.mjs                       # 战绩系统
│   ├── high_gate.mjs                  # 人类门禁 challenge 校验
│   ├── host_features.mjs              # 宿主特性探测
│   ├── killswitch.mjs                 # /panic 与注入总开关
│   ├── logic.mjs                      # 纯逻辑单测
│   ├── projection.mjs                 # token 会话投影
│   ├── protocol.mjs                   # 伪调用检测 → 纠正闭环
│   ├── reload_state.mjs               # /reload 状态保存与恢复
│   ├── rot_guard.mjs                  # 熔断计分 / 短路 / revive（14 项）
│   ├── schema.mjs                     # 工具参数 JSON Schema
│   └── smoke.mjs                      # 冒烟
│
├── docs/
│   ├── preview-rot-guard.png          # 会话报废熔断弹窗真实截图（1920×1200）
│   └── live-proof/                    # DSH 1.9.0 实测端点响应原文
│       ├── README.md                  # 版本兼容矩阵 + 复现命令
│       ├── health.json / gears.json / fish.json
│       └── brakes.json / protocol.json / meter.json
│
├── scripts/
│   ├── prepublish-check.cjs           # 发布前校验：JSON 无 BOM / 零依赖 / 全部测试
│   ├── verify-bundle-contract.cjs     # 模拟 dsh.pub / DSH Hub 的 25 项契约校验
│   └── rewrite-repo.cjs               # 按用户名改写 repository/homepage/bugs
│
├── publish.ps1                        # 一键上架助手（本地校验全自动，凭据步骤留给用户）
└── .github/workflows/ci.yml           # CI：语法 + JSON 无 BOM + 18 套件 + 零依赖安装验证
```

## 🗺️ 路线图 Roadmap

| ✅ 已实现 (v1.1.0) | 🔨 进行中 | 🧭 规划中 |
|---|---|---|
| 七档齿轮 + 全自动声明强制 | 熔断阈值自适应（按会话长度动态调整） | 多 provider 差异化刹车参数 |
| 四道动态刹车（重锚/权限墙/重读/伪调用） | 伪调用标记家族继续扩充（覆盖更多反代形态） | 刹车遥测可视化时间轴 |
| 会话报废熔断（计分 / 短路 / 血红弹窗 / revive） | 跨版本矩阵扩到更多 DSH 构建 | 档位预设包（按任务类型一键切换） |
| 伪调用检测含「未注册工具名」判定 | 全自动档的档位选择质量评估 | 团队共享的刹车策略配置 |
| 16 条硬约束独立 section 注入 | — | 插件间刹车协同协议 |
| 高危档人类门禁（challenge + TTL + 免责） | — | — |
| 全存档 token 记录（投影 + 来源标注） | — | — |
| 战绩系统七级段位 + 烂梗播报 | — | — |
| 27 个运维 API 端点 + 审计 JSONL | — | — |
| 跨版本降级（inject 仅三项必需） | — | — |
| 零依赖 / 免构建 / 18 个测试套件 | — | — |
| 官方商店字段（`engines.dsh`）与 bundle 契约自检 | — | — |

## 🤝 致谢

### 核心

| 代号 | 角色与贡献范围 |
|---|---|
| **ABI-ZTROS** | 项目发起人 · 产品设计与全部代码实现（宿主刹车管道 / 齿轮体系 / 硬约束条款 / 熔断机制 / 客户端 UI / 18 个测试套件） |

### 设计来源

- **DeepSeek Harness** —— 提供了 `systemPrompt.section` / `tools.register` / `webServer.register` 三个干净的扩展点，以及 `session/event` 与 `llm/stream` 两个真正能干预运行时的缝合线。没有这两个 seam，这道插件只能退化成一段长 prompt。
- **NoShitOutPut** —— 调用协议治理的雏形来自这个已并入的插件；MBFGA 接手后**从「只报告」推进到「检测 → 纠正」闭环**，并补上了伪工具结果与未注册工具名两族检测。
- **DeepSeek 娘 / 蓝色大肥鱼 / 鲸鱼娘** —— 战绩系统的梗出处。民间二创形象，设定是「爱吃白饭、上班摸鱼、偷懒嘴馋」。本插件只借梗，不改行为。

### 开源依赖

**没有。** `dependencies: {}` —— 这是刻意的设计，不是巧合。移除 zod 换成 40 行自写 `.parse` shim，换来的是：用户不需要联网拉依赖、不需要 build、不需要 allowlist 任何构建脚本。装完即用。

## 📜 许可声明

本项目采用 **MIT License**，完整文本见 [LICENSE](LICENSE)。

| 条款 | 内容摘要 |
|---|---|
| **许可性质** | 非独占、全球范围、免版税的版权许可 |
| **允许** | 使用、复制、修改、合并、发布、分发、再许可、销售软件的副本 |
| **要求** | 在所有副本或实质性部分中保留版权声明与许可声明 |
| **免责** | 软件按「现状」（AS IS）提供，不附带任何明示或默示保证；作者不承担因使用本软件产生的任何索赔、损害或其它责任 |

### 边界声明（诚实清单）

- **它约束行为，不保证正确**。齿轮决定「干多少」，硬约束决定「怎么干」，但答案对不对仍取决于模型。
- **它记录 token，不冒充账单**。真实费用以你的 API 供应商为准。
- **四道刹车都是「下一轮生效」**。发现问题时这一轮已经发出去了 —— 这正是熔断存在的原因：纠正不了的时候，只能止损。
- **熔断会真的停掉你的对话**。这是设计意图，不是 bug。想继续就点「恢复此会话」，或开新会话。
- **注入文本全部英文**。中文 prompt 的 token 成本显著更高；只有面向用户的自检页脚和弹窗是中文。

---

<p align="center">
  <small>Copyright © 2026 ABI-ZTROS · MIT License</small>
  <br/>
  <small>因为一条没有牙齿的 prompt，和一句祝福没有区别。</small>
</p>
