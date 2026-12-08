# 实测证据 / Live Proof

本目录记录 MBFGA 在**真实 DSH 运行环境**下的端点响应原文，用于发布时的可信度证明。
所有文件都是 `curl` 直接抓取，未经任何编辑。

## 采集环境

| 项 | 值 |
|---|---|
| DSH 版本 | **1.9.0**（DSH NEXT，`app.asar` 261.3MB） |
| 运行端口 | `http://127.0.0.1:49689` |
| 采集时间 | 2026-12-09 04:36:20 |
| 插件形态 | junction 直连源码，零依赖加载 |
| 装配次数 | **54 次**（`assemblyCount`） |

## 关键证据

### 1) 可选服务全部可用（跨版本兼容验证）

`health.json` 中的关键字段：

```json
"optionalServices": { "sessionProjections": true, "llm": true }
```

> 这两个服务是 MBFGA 的**可选增强**（token 记录 / 伪调用检测）。
> 在 DSH 1.9.0 上它们都存在，所以功能完整。
> 换到缺少它们的旧版本，插件仍会加载——只是这两项能力降级（见 `test/compat.mjs`）。

### 2) 动态刹车真的在干活（不是摆设）

`fish.json` 记录的真实战绩：

```json
{
  "rank": "摸鱼学徒",
  "total": 5,
  "hits": { "reanchor": 5, "privilegeWall": 0, "readOnce": 0, "noFakeCall": 0 },
  "lastLine": "又开始「再确认一下」了，打回重做。",
  "moyu": { "doubt": 31, "conflict": 21, "chars": 29555, "per1k": 1.48 }
}
```

> **5 次抽风重锚**在真实会话中被触发并记录。
> 摸鱼指数 1.48/千字符，高于阈值 0.8，说明模型确实在长会话里出现了自我怀疑循环，
> 而插件检测到了并做了干预。这是端到端链路（监听 → 计分 → 注入 → 记账）的实证。

### 3) 七档齿轮完整注册

`gears.json` 返回 7 个档位（6 强度 + `auto`），并声明了风险模型：

```json
"highGears": ["insane", "heavy-engineering"],
"autoGear": "auto"
```

### 4) 四道刹车默认全开

`brakes.json`：

```json
{ "reanchor": true, "privilegeWall": true, "readOnce": true, "noFakeCall": true }
```

### 5) 调用协议治理在线

`protocol.json` 明确返回了 "shit" 的唯一定义：

```json
"shitDefinition": {
  "meaning": "a tool call written as TEXT instead of the native tool_calls channel",
  "xmlMarkers": ["<invoke", "</invoke", "<parameter", "</parameter"],
  "lineMarker": "a line whose first token is the word call",
  "verdict": "shit = markers > 0"
}
```

## 版本兼容矩阵

| DSH 版本 | sessionProjections | llm | MBFGA 表现 |
|---|---|---|---|
| **1.9.0**（本机实测） | ✅ | ✅ | 全功能：齿轮 + 四刹车 + token 记录 + 伪调用治理 |
| 缺少 `sessionProjections` | ❌ | ✅ | 齿轮 + 三刹车 + 伪调用治理；token 记录降级为纯字符估算 |
| 缺少 `llm` | ✅ | ❌ | 齿轮 + 三刹车 + token 记录；伪调用检测关闭 |
| 两者都缺 | ❌ | ❌ | **仍能加载**：齿轮 + 抽风重锚 + 权限墙 + 重读拦截 |

> 关键设计：`inject` 只强依赖 `tools` / `webServer` / `systemPrompt`。
> Cordis 语义下，required service 缺失会**阻止插件加载**，所以可选能力一律运行时探测。

## 复现方式

```bash
# 确认插件在跑
curl -H "Origin: http://127.0.0.1:<port>" http://127.0.0.1:<port>/mbfga/api/health

# 看战绩
curl -H "Origin: http://127.0.0.1:<port>" http://127.0.0.1:<port>/mbfga/api/fish
```

> 注意：必须带 `Origin` 头。DSH 的 web 服务按会话上下文鉴权，
> 裸请求会返回 403 —— 那是正常的，不是插件故障。
