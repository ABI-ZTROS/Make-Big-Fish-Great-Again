# Make Big Fish Great Again

一个 DSH 插件，管两件事：让模型按你指定的强度干活，以及盯着它别在长任务里跑偏。

它不是又一段贴在系统提示里的祈使句。它真的去读模型的每一条推理、每一次工具调用，记账；越线了就在下一轮把话塞回模型嘴里。塞不回去的时候，它会直接把这一轮停掉。

零依赖，不需要构建，一个 tarball 装完就能用。

## 装它

```bash
dsh plugin --profile desktop add mbfga
```

离线装本地包也行：

```bash
dsh plugin --profile desktop add ./mbfga-1.1.0.tgz
```

应用里也能装：Plugin Manager → Install bundle → 指向这个包的目录。

不推荐从 git 装。官方文档写得很清楚，从 git 装拿到的是源码而不是构建产物，而且 pnpm 10 以后要用户自己 allowlist `prepare` 脚本——等于授权在你的机器上执行代码。npm 和 tarball 两条路都不需要任何构建权限。

想改默认档位，在 profile 的 patch 层写一行：

```yaml
- id: mbfga
  name: mbfga
  config:
    defaultGear: moderate
```

档位 id 写错了不会悄悄回退。它会记一条审计、把 `lastError` 填上，`/health` 里的 `configIssue` 也会如实告诉你写错的是哪个值。

## 档位

七档，前六档是手动挡。

| id | 中文 | 大概是什么感觉 |
|---|---|---|
| `conservative` | 保守 | 一句话交差，不推理不罗列，一个动作就停 |
| `moderate` | 中规中矩 | 结论在前，理由简短，重要的事验一次 |
| `slightly-aggressive` | 略微激进 | 摊开步骤，说明权衡过什么、放弃了什么 |
| `quite-aggressive` | 相当激进 | 把选项空间走一遍，用工具去证伪自己 |
| `insane` | 丧心病狂 | 完整推理树，每条死路都要走一遍 |
| `heavy-engineering` | 重型工程 | 需求、设计、实现、测试、验证全交付 |
| `auto` | 全自动 | 模型自己判级，但必须先声明 |

第七档有点特别。它把选强度的权力交给模型，代价是模型每轮第一行必须写 `档位: <中文> (<id>)`，然后整轮按自己报的强度干活。报了保守却写长篇，或者报了丧心病狂却敷衍两行，都算违约。

逼它先开口有用。一旦说出口，它就被自己的话锚住了，含含糊糊的空间被压掉大半。

档位有三层作用域：profile 里的默认档、单会话档（`POST /set`）、以及 prompt 文案覆盖（`POST /override`）。`/preview?gear=` 可以先看看注入会长什么样，不动任何会话状态。

`insane` 和 `heavy-engineering` 算高危档，只有人能开。流程是这样的：UI 先给你看风险说明和 notice 版本，倒计时走完才能输入确认词 `ENABLE_MAX`，然后宿主校验三样东西——notice 版本、确认词、以及它自己签发的 challenge（`<sid>:ENABLE_MAX:mbfga:<startedAt>`）。授权默认十分钟过期，过期就停止注入。想选无时间限制也可以，但得额外勾一个二级免责声明，宿主会校验 `disclaimerAccepted`。

这套东西的用意是：在 UI 上点一下不算授权，得有服务端认得的凭据。只有弹窗和倒计时，那是仪式，不是门禁。

Agent 走 `mbfga_set_gear` 工具路径也开不了高危档，因为那条路上没有人类授权凭据。非全自动状态下，Agent 也不能自己跳进 `auto`。

## 刹车

四道，全部实时。插件订的是 DSH 的 `session/event` 和 `llm/stream`，所以它能看见模型正在想什么、正在调什么。

### 抽风重锚

长任务跑久了，模型会开始左右互搏：反复重述目标、对同一个决定自我怀疑、在没有新证据的时候反复检查同一个东西。实测过一个真实会话，重述 340 次、废话 376 次、模糊措辞 261 次、反复权衡 215 次。

插件统计的是「抽风密度」：怀疑词（等等、再确认、不确定、hmm、actually、but wait 之类）加两难词（也许、或者、试试、maybe、perhaps、alternatively 之类，权重 0.6，因为模棱两可比自我怀疑证据弱）。

推理窗口攒够 1500 字符后开始判断，每千字符权重和超过 0.8 就触发，冷却 60 秒。触发时下一轮装配会多一段 `[MBFGA RE-ANCHOR]`。

还有一个补充触发：短块连发。400 字符以内的小段里挤了两个以上抽风词，连续三次、累计 600 字符，也算触发。这条是专门补的，因为纯密度统计会漏掉这种形态——每块都很短，摊到千字符上密度反而不高，但人读起来就是废话连篇。

### 权限墙强制提问

模型撞上 `Access denied` 之后，往往不问人，而是开始琢磨怎么提权。同一个会话里测到 `runas` 出现 128 次、`-Verb RunAs` 37 次、`schtasks` 18 次、`net localgroup administrators` 8 次，而 42 个涉权推理块里只有 4 个提到要问用户。

插件盯的是同一段推理里同时出现权限墙和提权手段。命中就在下一轮注入拦截：不许 runas、不许 UAC 绕过、不许 schtasks、不许动 ACL，必须立刻调提问工具，并且要给三个具体选项（杀 DSH 用管理员重启、用户自己手动执行、换成不需要特权的方案）。

### 重读拦截

读完文件不下结论，反复回去读同一个文件。最夸张的一次，`LocalGateway.cs` 被读了 194 次，`MainWindow.xaml.cs` 72 次，`Store.cs` 44 次。

插件按路径数 read 次数，同一个文件超过 6 次就注入：这个文件已经读过了，别再读；要定位就 grep 精确取行；读完立刻写一句 `PROVEN: <事实> at <文件:行>`。为了「刷新记忆」而重读是被明令禁止的。

### 伪调用纠正

模型把工具调用写成文本——写个 `<invoke>` 标签，或者单独一行 `call xxx`。看起来像调了，其实一个字都没执行。

插件监听 LLM 流，一边流一边扫标记。命中就记下来，下一轮装配注入一句：你上一轮把工具调用写成了文本，那个动作算失败，现在就重新用原生调用发起。

1.1.0 把标记家族补全了。起因是一次真实事故：模型没发原生调用，而是把整段伪造的工具往返写进了正文，形态大致是这样：

```
<toolresult>
<function_results>
<result>
<name>ToolSearch</name>
<output>{"tools":[{"name":"client_read", …}]}</output>
</result>
</function_results>
<assistant>
<function_calls>
<function_call><name>client_pwsh</name><arguments>{"command":"…"}</arguments></function_call>
</function_calls>
```

旧正则只认 `<invoke>` 和 `<parameter>`，那一轮报的是「伪调用=无」。现在认的范围是：

- 伪调用块：`<invoke>` `</invoke>` `<parameter>` `</parameter>`
- 伪工具结果：`<toolresult>` `<function_results>` `<function_calls>` `<function_call>` `<tool_call>`
- 单独一行以 `call` 开头

还有一条更有用的：从伪调用标记里把工具名抽出来（`<name>`、`<tool_name>`、`name=` 三种写法），拿到本回合 `options.tools` 的注册表里对。对不上就是伪造。那次事故里出现的 `ToolSearch`、`client_pwsh`、`client_read`，在当时的 103 个真实工具里一个都不存在。而 `pwsh` 这种注册过的名字出现在标记里不会误报。

四道刹车都能单独关，`/brakes` 里有开关。想留着齿轮但嫌刹车吵，关掉就行。

## 熔断

四道刹车有个共同的局限：都是下一轮才生效。发现问题的那一刻，这一轮已经发出去了。

但有一类坏法纠正不了。上下文里已经堆满了伪造的工具结果，模型把它们当成事实继续往下推。这时候再灌多少纠偏提示，都是在垃圾上盖楼。

1.1.0 加了熔断。它是会话级风险分，满分 100：

| 信号 | 加分 |
|---|---|
| 伪调用回合，该会话第一次 | +45 |
| 伪调用回合，之后每一次 | +25 |
| `unknown tool` 失败结果，每次 | +15 |

30 分开始警告，还能正常用，只是记在账上。70 分判定报废，这个会话的下一次 `llm/stream` 会被直接短路——`next()` 根本不调用，模型一次都不跑，流里只回一段终止说明再 `finish` 收尾。

同时客户端每 3 秒轮询一次 `/mbfga/api/rot`，发现报废就通过 `createPortal` 挂到 `document.body` 上弹一个全屏的红框：

![熔断弹窗实拍](docs/preview-rot-guard.png)

这段话是逐字写死的，占位符会自动填：

> 很抱歉,此对话由于AI幻觉或Prompt投毒导致了难以纠正的灾难性调用问题,MakeBigFishGreatAgain已经终止此对话.
>
> **发生了什么:** 此对话出现了「两次把工具调用写成文本，涉及不存在的工具 ToolSearch、client_pwsh」，经过统计分析,其危险程度已经超过了安全值 70,我们不得不为了您的 Token 消耗量和使用体验停用对话避免更大的灾难出现.
>
> **我可以做什么:** 使用新对话诊断当前会话ID:session-…,分析故障源.或者如果事态紧急可以考虑紧停用非必要插件以继续您的任务

弹窗上给了四个按钮，都是为了让下一步立刻能动起来：

- 技术明细：展开分数、伪调用回合数、unknown tool 次数，以及每条 `+45/+25/+15` 的依据
- 复制诊断文本：把会话 ID、分数、原因、依据拼成一段，直接粘到新会话里
- 复制新对话开场白：预填一句「请诊断会话 `<id>` 的灾难性工具调用故障……并读取会话存档」
- 恢复此会话：调 `POST /rot {action:'revive'}`，换来 **20 分钟豁免期**。分数不清零、也不拦你，
  这 20 分钟里会话正常跑，右下角有个小倒计时；到期时分数若仍在阈值之上，立刻重新终止，不再给第二次豁免

熔断的前提写在这里：有些对话该放弃，而不是该抢救。继续往污染的上下文里灌 prompt，花的是你的 token，坏的是你的判断。

### 豁免期

「恢复此会话」不是把分数清零重来。清零等于取消熔断——已经报废的上下文可以被无限延长，那这套东西就白做了。

它做的是给一个 20 分钟的抢救窗口：

- 豁免期内会话正常跑，模型照常调用，不会突然被掐断
- 风险分冻结在 70，不会因为新的伪调用继续往上涨（涨也没有意义，已经判死了）
- 但伪调用仍会被登记，下一轮照样注入 NO-FAKE-CALL —— 豁免不等于放弃纠正
- 对话里会多一段同样血红色的提示（不是弹窗），写明还剩多少时间、到期会怎样
- 右下角挂一个小倒计时卡片，不挡操作、不抢焦点，剩余不到 1 分钟时边框变亮红
- 时间一到，分数若仍高于 70，立刻重新终止，并且这次提示语改成「豁免期已结束」，不再重复第一次的话

换句话说：豁免期是让你**把能救的东西捞出来**，不是让你**继续在这个上下文里干活**。

`/brakes` 里有 `rotGuard` 开关，只想要记账不要熔断也可以。每次判定报废都会落一条 `session-condemned` 审计，带分数和最近四条依据。

## 硬约束

16 条，作为独立系统级 section 注入（`mbfga:hard-rules`，order 20060），开头就写明覆盖齿轮段落里任何更宽松的措辞。意思是：就算某个齿轮的文案被 `/override` 改乱了，硬约束照样生效。

前 11 条是工程纪律：执行链、因果链、返回链（参数到底传过来了没有、因果有没有已核实的前因、null 和 NaN 防了没有）、真实性（这段代码真在跑吗，不是空壳假返回）、针对性（只读相关段和直接上下游，别大范围扫）、严谨性（没索引就先建）、灵活性、工程性、理智性（禁拟声、禁 CoT 自讼）、去神圣化、UI 设计。

后 5 条是补丁，每一条背后都有一个被量化过的失败模式：长任务反抽风、权限墙必提问、表达不清必提问、读完即决断、证据即决断。

## 调用协议

`mbfga:protocol`（order 20070）只管一件事：怎么调。不管干多少。

每个动作都必须是原生 `tool_calls`。写成文本算失败，不算完成。参数必须是一个符合 schema 的 JSON 对象，不许写占位符，不许拿 Markdown 包起来。读用 read、写用 write/edit、找用 glob、搜用 grep，不许拿 shell 凑合。没有工具证据不许声称「文件已写」「测试通过」。

而且它真的会检查。每轮末尾会有一行中文自检，只给你看，不进 prompt，所以不花 token：

```
[MBFGA] 本地自检：伪调用=无 标记数=0 原生工具调用=3 工具数=47 提问工具=有 goal工具=有
```

命中时会明确写出来：

```
[MBFGA] 本地自检：伪调用=有 标记数=9 原生工具调用=0 工具数=103 提问工具=有 goal工具=有
```

## token 记录

常规做法要么不统计，要么自己按字符拍脑袋估。插件注册了一个会话投影，跟 DSH 自己的 sessionStats 走同一条链路，折叠的是完整事件日志——历史会话和实时会话用同一套逻辑。

优先取模型真实上报的 `usage.inputTokens` 和 `usage.outputTokens`。反代或者自定义 API 不上报的时候，回退到字符估算（3.5 字符一个 token 的启发式），并且在数据里标清楚这是估算。每会话一张卡片，可以展开到消息级；`onChanged` 会推实时更新，不用手动点。

真金白银还是以你的 API 账单为准。这里只做记录和估算，不冒充账本。

## 端点

```
GET  /mbfga/api/health        档位分布、刹车状态、熔断统计、可选服务可用性
GET  /mbfga/api/meter         token 记录 + CoT 抽风遥测
GET  /mbfga/api/rot           会话报废风险快照
POST /mbfga/api/rot           {action:'revive', sessionId} 授予 20 分钟豁免期
GET  /mbfga/api/gears         档位列表
GET  /mbfga/api/current       当前会话档位
POST /mbfga/api/set           设置档位
POST /mbfga/api/reset         重置单会话
POST /mbfga/api/reset-all     重置全部
GET  /mbfga/api/state         运行时状态
GET  /mbfga/api/prompt        当前注入的 prompt 段
GET  /mbfga/api/preview       预览某个档位注入会长什么样
POST /mbfga/api/override      热改档位文案
POST /mbfga/api/override-revert  回滚
GET  /mbfga/api/brakes        刹车开关
POST /mbfga/api/brakes        逐项启停
GET  /mbfga/api/protocol      协议治理状态
POST /mbfga/api/protocol      开关 section 与页脚
GET  /mbfga/api/high-gate     高危档授权前置信息
POST /mbfga/api/activate-high 走授权链激活高危档
POST /mbfga/api/revoke-all    撤销全部授权
GET  /mbfga/api/injection     注入总开关
POST /mbfga/api/injection     开关
POST /mbfga/api/panic         紧急停止注入
GET  /mbfga/api/audit         审计 ring
GET  /mbfga/api/audit-export  导出 JSONL
GET  /mbfga/api/locale        UI 文案
POST /mbfga/api/reload        保存状态
GET  /mbfga/api/fish          战绩
```

`/panic` 同时接受 GET。UI 崩了改不了设置的时候，浏览器直接敲这个地址就能停掉注入，下一轮生效。

## 版本和兼容

当前 1.1.0。

`inject` 里只写了三项：`tools`、`webServer`、`systemPrompt`。这三项缺任何一个，插件确实没法工作。

`sessionProjections` 和 `llm` 没写进去，改成运行时用 `ctx.get(name, false)` 探测。这么做的原因是 Cordis 的语义——写进 `inject` 的必需服务一旦缺失，插件整体不加载。要是把这两个也当必需的，任何缺少它们的 DSH 构建都会让整个插件罢工。现在缺了只是降级：没有投影就退回纯字符估算，没有 llm 就关掉伪调用检测和熔断，齿轮和另外三道刹车照常跑。

`/health` 里的 `optionalServices` 会如实报告本机缺哪一项。

在 DSH 1.9.0 上实测过：`optionalServices: {sessionProjections: true, llm: true}`。

## 战绩

每次刹车真实命中都记一笔，然后包装成七级段位：

| 累计 | 段位 |
|---|---|
| 0 | 滚木（空气，一条都没拦到） |
| 1 | 初出茅庐 |
| 5 | 摸鱼学徒 |
| 15 | 摸鱼稽查员 |
| 30 | 摸鱼提督 |
| 60 | 白饭守护者 |
| 120 | 鲸鱼克星 |

命中时随机播一句，比如「写了个假的工具调用就想混过去？中奖。」「同一个文件读了八百遍，白饭都凉了。」

梗来自 DeepSeek 娘／蓝色大肥鱼／鲸鱼娘那套民间二创设定，爱吃白饭、上班摸鱼那种。插件只借这个梗，不改任何行为。战绩是纯展示层，跟刹车判据一点关系都没有。

`GET /mbfga/api/fish` 能拿到完整数据，包括一个「摸鱼指数」——全会话 CoT 的抽风密度。滚木是空气的意思，也是实话：没命中说明模型今天很乖，或者你在问很简单的问题。

## 开发

```bash
# 语法门
node --check lib/index.js && node --check lib/client.js

# 全量测试（18 个套件）
for f in test/*.mjs; do node "$f" || exit 1; done

# 发布前契约自检
node scripts/verify-bundle-contract.cjs
```

测试不需要 DSH 在跑，也不需要任何依赖。它们用假的 `ctx` 驱动真实的插件代码。

```
lib/index.js      宿主：齿轮、硬约束、刹车管道、熔断、token 投影、27 个端点
lib/client.js     客户端：齿轮选择器、授权弹窗、熔断血红弹窗、设置页面板
cordis.patch.yml  bundle 挂载，插入 id=mbfga 行
locale/*.json     UI 文案，zh / en 各 40 条
test/*.mjs        18 个套件
docs/             截图 + DSH 1.9.0 实测端点响应原文
scripts/          发布校验脚本
```

三条约定：

注入给模型的文本全部用英文。中文 prompt 的 token 成本明显更高，只有面向你的自检页脚和弹窗是中文。

新增刹车必须在 `runtime.brakes` 里有开关，并且接进 `/brakes`。

不引运行时依赖。这是刻意的，不是巧合。为了删掉 zod 换了一套四十行的 `.parse` shim，换来的结果是用户不用联网拉依赖、不用 build、不用 allowlist 任何构建脚本。

## 三层真相

| 层 | 改它要做什么 |
|---|---|
| 配置 / 文案 / 档位 | 不用管，下一轮装配就生效 |
| 客户端 UI | 刷新页面 |
| 宿主 `lib/index.js` | 重启 DSH |

DSH 用固定 URL 加载 ESM，模块一旦求值就留在内存里，从内部没法让缓存失效。所以有 `/reload`：它把档位、授权、计量、override、注入开关全部存盘（带 `ver` 字段），重启后自动恢复。版本对不上就直接放弃恢复，不迁移、不猜。

热重载做不到，但状态可以不丢。

## 边界

- 它约束行为，不保证答案正确。齿轮决定干多少，硬约束决定怎么干，对不对还得看模型。
- 它记录 token，不当账单。真实费用以你的 API 供应商为准。
- 四道刹车都是下一轮生效。发现问题的那一刻，这一轮已经发出去了——这也是熔断存在的原因。
- 熔断会真的停掉你的对话。这是设计，不是 bug。想继续就点恢复，或者开新会话。
- 注入文本全英文。只有给你看的页脚和弹窗是中文。

## 许可

MIT，全文见 [LICENSE](LICENSE)。

---

因为一条没有牙齿的 prompt，和一句祝福没有区别。
