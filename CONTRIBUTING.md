# 贡献与开发说明

## 本地开发

本仓库**就是** bundle 根目录（`package.json` + `cordis.patch.yml` 在此），
不需要子目录。DSH 安装时直接指向本目录即可。

```bash
# 链接进 profile（开发模式，改完重启 DSH 生效）
dsh plugin --profile desktop add D:/path/to/this/repo

# 或装 tarball
npm pack
dsh plugin --profile desktop add ./mbfga-1.0.0.tgz
```

## 跑测试

```bash
# 全部 17 个套件
for f in test/*.mjs; do node "$f" || exit 1; done
```

测试不需要 DSH 运行，也不需要任何依赖——它们用假的 `ctx` 驱动真实的插件代码。

## 代码地图

| 文件 | 职责 |
|---|---|
| `lib/index.js` | 宿主：齿轮 prompt、16 条硬约束、四道动态刹车、调用协议治理、token 投影、Web API |
| `lib/client.js` | Web UI：齿轮选择器、高危授权弹窗、计量面板、CoT 抽风监测、审计与覆盖面板 |
| `cordis.patch.yml` | bundle 挂载：插入 `mbfga` 行并给出默认配置 |
| `locale/*.json` | UI 文案（zh/en），由 `/locale` 端点下发 |

## 改动约定

- **注入文本用英文**：中文 prompt 的 token 成本显著更高。只有面向用户的自检页脚用中文。
- **新增刹车必须可关闭**：在 `runtime.brakes` 里加开关，并接进 `/brakes` 端点。
- **新增 API 端点必须进 `/health` 或 `/meter` 的可观测字段**：用户要能看见它在干什么。
- **不引入运行时依赖**：本项目零依赖是刻意设计（免构建、免 allowlist、装完即用）。
- **改完必须跑全量测试**：17 个套件里有 3 个是防回归的关键护栏（`compat` / `protocol` / `fish`）。

## 提交前自检

```bash
node --check lib/index.js          # 括号/语法
node test/compat.mjs               # 跨版本降级
node test/protocol.mjs             # 伪调用检测->纠正闭环
node test/fish.mjs                 # 战绩系统
```
