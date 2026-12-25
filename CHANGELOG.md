# 更新日志 / Changelog

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)：
`MAJOR.MINOR.PATCH`

- **MAJOR**：破坏性变更（齿轮 id 重命名、API 端点删除、注入语义改变、状态文件格式不兼容）
- **MINOR**：向下兼容的新功能（新齿轮、新刹车、新端点、新梗）
- **PATCH**：向下兼容的修复（bug、文案、阈值微调、性能）

## 版本策略（重要）

| 变更类型 | 版本位 | 用户需要做什么 |
|---|---|---|
| 改 `lib/index.js` 宿主逻辑 | 任意 | **重启 DSH**（ESM 固定 URL 加载，模块缓存无法从内部失效） |
| 改 `lib/client.js` 客户端 | 任意 | 刷新页面（客户端模块会清缓存重载） |
| 改齿轮文案 / 配置 / 刹车开关 | 任意 | 无需操作，热生效 |
| 改状态文件格式 | **MAJOR** | 旧 `mbfga-state.json` 会被忽略并重建 |

> 状态文件带 `ver` 字段。读取时版本不匹配直接放弃恢复（不迁移、不猜测），
> 宁可丢状态也不带病运行。

## [1.2.4] - 2026-12-26

### 修复：KaTeX 里的中文渲染成空白（DSH 近期版本丢失 CJK 字体回退）

- **现象**：` ```math ` 围栏里的 `\text{中文}` 显示为空白，看起来像「LaTeX 没渲染」；
  用户确认旧版本 DSH 能正常显示，说明是近期版本丢失了某层回退
- **实测定位（逐条可复现）**：
  1. KaTeX 渲染 `\text{中文}` 时，可视图层给 CJK span 打 class `cjk_fallback`：
     `<span class="mord textbf cjk_fallback">会话报废风险</span>`（实测 0.18.7 与 0.19.2 一致）
  2. 该 class 只由 KaTeX 的 buildHTML 添加，**不附带字体定义** —— 字体由宿主页面负责
  3. 官方 `katex.min.css` 里**没有** `.cjk_fallback` 规则（0.18.7 / 0.19.2 均无）
  4. DSH 打包的 `app.asar`（380MB）里 `cjk_fallback` 出现 **0 次** —— 宿主也没补这条
  5. 因此 CJK 字符继承 `.katex{font:1.21em/1.2 KaTeX_Main,Times New Roman,serif}`；
     KaTeX_Main 无 CJK 字形且无中文字体回退链 -> 浏览器排空白

- **修复**：客户端注入 `.katex .cjk_fallback` 字体栈
  （`Microsoft YaHei` / `PingFang SC` / `Noto Sans CJK SC` / `SimSun` 等 + `!important`，
  避免被同权重 `.katex .textrm{font-family:KaTeX_Main}` 覆盖）
- 注入点：`lib/client.js` 的 `apply(ctx)` 开头调用 `ensureKatexCjkFallback()`，幂等、
  DOM 不可用时静默跳过（测试环境安全）
- 效果：**历史消息里那 24 个旧围栏也会恢复显示**，不需要开新会话

### 附带纠正

- 此前笔记里「KaTeX 天生不支持中文」的判断不完整：KaTeX 有 `cjk_fallback` 机制，
  只是它把这个 class 的字体责任交给了宿主，而 DSH 近期版本没有再提供

## [1.2.3] - 2026-12-24

### 新增：/rot 的 clear 动作（彻底清除会话标记）

- **背景**：rot 记录只存在宿主内存 `runtime.rot`，`saveState` / `restoreState` 均不含它
  （实测两个函数内 `rot` 引用数 = 0）。因此它不会落盘、不会被 `/reload` 恢复，
  插件重载时 `runtime` 重建即全清
- **新增** `POST /mbfga/api/rot {action:"clear", sessionId}`：定向删除该会话的全部标记
  （分数、伪调用回合、unknown tool 次数、豁免期、revives 计数一次归零），
  行为上等于这个会话从未被判过报废
- 不传 `sessionId` 则清空全部会话记录
- 与 `revive` 的区别：`revive` 保留分数、只给 20 分钟豁免窗口；`clear` 是真正归零
- 审计新增 `rot-cleared` / `rot-cleared-all` 两类事件，记录被清除时的分数与 revives
- 清除只清状态，不废防护：清除后再次伪调用仍从 45 分重新计分
- 新增 `test/rot_clear.mjs`（9 项）：定向清除 / 旁观者不受影响 / 熔断解除 / 全量清空 / 防护仍在

## [1.2.2] - 2026-12-24

### 修复：豁免提示注入了但界面上看不见

- **现象**：会话被判报废后用「恢复此会话」启用，审计日志里 `rot-revived` 记录正常（`exemptMs:1200000`），
  但对话里既看不到豁免说明，也看不到倒计时
- **实测定位**（session-4ff5e9a3 存档）：豁免文本确实被注入 —— seq 13607 的 `text(397)` 块内容为
  「豁免期 20 分钟，剩余 17:37」，与 revive(08:35:11) + 20min = 08:55:11、消息时间 08:37:34 的差值精确吻合，
  证明是插件注入而非模型自编
- **根因**：该文本用 ``` math 围栏 + `\textcolor{#8B0000}` 包装，依赖 DSH 的 KaTeX 渲染管线。
  在本机该管线未把它渲染成可见红字，界面上只是一个不显眼的代码块 —— 提示的可见性**不能赌在渲染器上**
- **修复**：`rotTexLine()` → `rotWarnLine()`，输出纯文本 + markdown 引用前缀（`> `）；
  报废警告与豁免说明共两处同步替换，`rotTexEscape()` 一并删除
- **增强**：新增 `rotExemptCountdown()` —— 豁免期内**每轮**追加一行纯文本倒计时
  （`> [MBFGA 豁免中] 剩余 17:37（到期将重新终止本会话）`），不依赖客户端组件，刷新页面前也能看见
- 首次豁免仍发完整说明（含风险分、到期后果、抢救建议），之后每轮发倒计时
- test/rot_exempt.mjs 断言按纯文本形态更新，并新增「第二轮起每轮发倒计时」检查

## [1.2.1] - 2026-12-24

### 修复：插件被判「与当前 DSH 版本不兼容」而无法运行

- **根因**：`package.json` 里写了 `engines.dsh: ">=0.3.0"`，而本机 DSH 宿主包
  （`@deepseek-ai/dsh-tools` / `dsh-brand` / `dsh-util-values`）版本是 `0.1.2-rc.1`。
  semver 下 `0.1.2 < 0.3.0` 不满足，DSH 据此判定不兼容并把插件标记为「未运行」
- **修复**：删除 `engines` 字段。DSH 只在包声明了该字段时才做版本比较，不声明即不比较
- 该字段原本是为了对齐 dshfind 索引里的 `engines.dsh` 而加，但那是索引器的输出，
  不是包必须声明的字段——为它牺牲插件可加载性是本末倒置

## [1.2.0] — 2026-12-24

### 报废豁免期（revive 语义变更）

- **行为变更**：`POST /mbfga/api/rot {action:'revive'}` 不再把风险分清零，改为授予 **20 分钟豁免期**。
  清零等于取消熔断——已报废的上下文可被无限延长，机制形同虚设
- 豁免期内：会话正常调用模型；风险分冻结（伪调用不再加分）；但伪调用仍登记 NO-FAKE-CALL 待纠正
- 对话内追加一段同款血红 LaTeX 提示（非弹窗），写明豁免时长、剩余时间、到期后果；只发一次，且只挂在无原生工具调用的终结步上（保护 tool_use/tool_result 相邻性）
- 客户端新增右下角倒计时浮窗 RotExemptBadge：不挡操作、不抢焦点、本地每秒递减 + 每 3 秒轮询校准；剩余 <= 1 分钟边框变亮红
- 豁免到期且分数仍 >= 70 → 立即重新终止，提示语改成「豁免期已结束」
- 修复：二次报废不弹窗。去重键从 condemnedAt 改为 condemnedAt:revives（分数冻结后 condemnedAt 不再变化，旧键会吞掉第二次弹窗）
- /rot 新增 exempt / exemptRemainingMs / exemptPeriodMs / exemptCount / revivedCount；/health 的 rot 新增 exempt / revived / exemptPeriodMs
- 新增 test/rot_exempt.mjs（18 项）：计分 → 短路 → 豁免 → 提示只发一次 → 冻结 → 仍纠正 → 统计
- test/rot_guard.mjs 的 revive 断言按新语义更新

## [1.1.0] — 2026-12-22

### 伪调用检测升级（session-e7860373 turn 17 复盘）

- `PSEUDO_XML_RE` 扩到 `<toolresult>` / `<function_results>` / `<function_calls>` / `<function_call>` / `<tool_call>`
- 新增**未注册工具名判定**：伪调用标记里的 `<name>` / `<tool_name>` / `name=` 若不在 DSH 注册工具表（`options.tools`）里，即计为伪调用（例如 `ToolSearch` / `client_pwsh`）。注册过的名字（如 `pwsh`）不误报
- `detectFakeCall(text, toolNames)` 返回 `{markers, unknown}`；旧 `detectFakeCallMarkers` 保留

### 会话报废风险 rot guard

- 风险分 0–100：伪调用 **+45**（首次）/ **+25**（之后每次）；`unknown tool` 结果 **+15**
- ≥30 → warn；≥70 → **condemned**
- condemned 会话的 `llm/stream` **直接短路**（`next()` 不再调用模型），返回终止说明流
- 客户端每 3 秒轮询 `/mbfga/api/rot`，condemned 时弹全屏 modal：「⚠ 会话报废警告 —— 这个对话已经难以通过 Prompt 抢救」+ 触发依据
- 新端点 `GET /mbfga/api/rot?sessionId=…`，`POST /mbfga/api/rot {action:'revive', sessionId}` 复位
- `/brakes` 新增 `rotGuard`；`/health` 报 `rot:{condemned,tracked}`；`/protocol` 报 `lastUnknownNames`
- 新增 `test/rot_guard.mjs`（14 项）

## [1.0.0] — 2026-12-08

首个公开版本。

### 齿轮

- 七档 token 消耗控制：`conservative` / `moderate` / `slightly-aggressive` /
  `quite-aggressive` / `insane` / `heavy-engineering` / `auto`
- `auto`（全自动）：模型每回合强制自选一档并声明，然后按该强度执行
- 高危档（`insane` / `heavy-engineering`）人类门禁：notice 版本 + 确认词 +
  宿主签发 challenge + 10 分钟 TTL；可选「无时间限制」但需二级免责确认

### 动态刹车（实时干预）

- `[MBFGA RE-ANCHOR]` 抽风重锚：怀疑词 + 两难词（权重 0.6）+ 短块连发检测，
  阈值 0.8/千字符，窗口 ≥1500 字符
- `[MBFGA PRIVILEGE WALL]` 权限墙强制提问：检测「权限墙 + 提权手段」同现
- `[MBFGA READ-ONCE]` 重读拦截：同一文件读取 ≥6 次
- `[MBFGA NO-FAKE-CALL]` 伪调用纠正：检测 `<invoke>` / 行首 `call` 后下一轮注入
- 四道刹车均可通过 `/brakes` 单独开关

### 系统级约束

- 16 条硬约束（`mbfga:hard-rules`，order 20060）
- 调用协议治理（`mbfga:protocol`，order 20070）

### 记录与观测

- 全存档 token 投影（`mbfgaTokens`）：真 `usage` 优先，字符估算回退并标注来源
- `/meter` 含 CoT 抽风遥测；`/health` 含档位分布与可选服务可用性
- `/fish` 战绩系统：滚木/中奖/摸鱼，七级段位
- 审计落盘 JSONL + 导出

### 工程

- **零运行时依赖**：移除 zod，自带 `.parse` shim
- **免构建**：纯 ESM，`lib/` 直接可加载
- **跨版本降级**：`inject` 仅强依赖 tools/webServer/systemPrompt，
  sessionProjections 与 llm 运行时探测，缺失则降级而非罢工
- 17 个测试套件，含跨版本、协议闭环、战绩三组防回归护栏
