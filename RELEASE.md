# 发布检查表 / Release Checklist

本文件供维护者使用，记录上架公开目录的完整路径与硬性要求。

## 一、硬性契约（缺一不可）

| # | 要求 | 依据 | 状态 |
|---|---|---|---|
| 1 | 公开 GitHub 仓库，**bundle 在仓库根目录** | [dsh.pub](https://dsh.pub/en/submit/) | ✅ 根目录含 package.json / cordis.patch.yml / lib/ |
| 2 | `package.json` 声明 `dsh.bundle.patch` | [DSH Hub](https://dshhub.dev/docs/publish) | ✅ `./cordis.patch.yml` |
| 3 | 需要 UI 时声明 `dsh.client` | 同上 | ✅ platform=web，inject 两个 UI 包 |
| 4 | README 含 `dsh plugin add` 示例 | 同上（社区检查器会警告缺失） | ✅ |
| 5 | 带 `dsh-plugin` 话题标签 | [官方 README](https://github.com/topics/dsh-plugin) | ⬜ 推仓库时在 GitHub 设置里加 |
| 6 | 不复用官方核心 row id（tools/session/llm/web/permission） | DSH Hub | ✅ row id = `mbfga` |
| 7 | 有 LICENSE | dsh.pub 校验项 | ✅ MIT |
| 8 | 有 README | dsh.pub 校验项 | ✅ |
| 9 | 运行入口可加载 | dsh.pub 校验项 | ✅ 零依赖实测通过 |

## 二、为什么选 tarball/npm 而不是 git 安装

官方文档明确指出：从 git 安装会取**源码而非构建产物**，且 pnpm ≥10 要求用户
显式 allowlist `prepare` 脚本（等于让用户授权在本机执行代码）。

因此本项目选择：

- **发布 npm 包**（`pnpm publish` 时 `lib/` 已就绪）
- 或 **发布 tarball**（`npm pack` 产出，用户 `dsh plugin add ./mbfga-1.0.0.tgz`）

两条路径都**不需要任何构建权限**，符合"轻松上阵"原则。

## 三、上架步骤

### 1) 推到 GitHub

```bash
git remote add origin git@github.com:<你的用户名>/mbfga.git
git push -u origin main
```

推完在仓库设置里补：

- Description：`Make Big Fish Great Again — 7 gears + real-time CoT brakes for DeepSeek Harness`
- Topics：`dsh-plugin` `deepseek-harness` `cordis` `prompt-engineering` `anti-hallucination`

### 2) 更新 package.json 的仓库地址

把占位符 `YOUR_NAME` 换成真实用户名（`repository` / `homepage` / `bugs` 三处），
然后重新 `npm pack` 并提交。

### 3) 提交到目录站

- **dsh.pub**：打开 <https://dsh.pub/en/submit/>，粘贴仓库 URL，等待自动校验 → 自动合并 PR
- **DSH Hub**：打开 <https://dshhub.dev/submit>，按模板提交，人工检查 topic / README 安装命令 / license

### 4) 发 npm（可选但推荐）

```bash
npm publish --access public
```

发完后用户可以最简方式安装：

```bash
dsh plugin --profile desktop add mbfga
```

## 四、发布前自检命令

```bash
# 1) 全部测试通过（16 个套件）
for f in test/*.mjs; do node "$f" || exit 1; done

# 2) 零依赖安装验证
npm pack
mkdir -p /tmp/zt && cd /tmp/zt
echo '{"name":"t","private":true}' > package.json
npm install /path/to/mbfga-1.0.0.tgz --no-save
node -e "import('mbfga').then(m=>console.log('OK gears='+m.GEARS.length))"

# 3) JSON 无 BOM（带 BOM 会让 Node 解析失败）
node -e "['package.json','locale/zh.json','locale/en.json'].forEach(f=>JSON.parse(require('fs').readFileSync(f,'utf8')))"

# 4) 括号配平（曾因中文注释吞掉换行导致 apply() 提前闭合）
node --check lib/index.js
```

## 五、已知边界（诚实声明）

- **宿主代码改动需重启 DSH**：DSH 用固定 URL 加载 ESM，`dsh-hmr` 只清路径解析缓存，
  已求值的模块仍在内存（见 `dsh-hmr` 源码注释 "Loaded modules stay evaluated"）。
  插件提供 `/reload` 保存状态，但重启本身必须由用户完成。
- **动态刹车都是"下一轮生效"**：发现问题时这一轮已经发出去了。
- **token 记录不冒充账单**：真金白银以 API 供应商为准。
- **注入文本全英文**：中文 prompt 的 token 成本显著更高，只有面向用户的自检页脚是中文。
