// 模拟 dsh.pub / DSH Hub 的 bundle 契约校验，提前发现会被拒的问题。
// 依据：https://dsh.pub/en/submit/ 与 https://dshhub.dev/docs/publish
const fs = require('fs');
const path = require('path');

const problems = [];
const warns = [];
const ok = [];

function check(cond, msg, level) {
  if (cond) ok.push(msg);
  else if (level === 'warn') warns.push(msg);
  else problems.push(msg);
}

// ---- 1. 仓库根目录必须是 bundle 根 ----
check(fs.existsSync('package.json'), '仓库根有 package.json');
check(fs.existsSync('cordis.patch.yml'), '仓库根有 cordis.patch.yml');
check(fs.existsSync('lib/index.js'), '仓库根有 lib/index.js（宿主入口）');
check(fs.existsSync('lib/client.js'), '仓库根有 lib/client.js（客户端入口）');

// ---- 2. package.json 元数据 ----
let pkg = null;
try {
  pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  ok.push('package.json 是合法 JSON');
} catch (e) {
  problems.push('package.json 解析失败: ' + e.message);
}

if (pkg) {
  check(typeof pkg.name === 'string' && pkg.name.length > 0, 'name 已声明');
  check(/^\d+\.\d+\.\d+/.test(pkg.version || ''), 'version 是语义化版本 (' + pkg.version + ')');
  check(typeof pkg.description === 'string' && pkg.description.length > 20, 'description 足够描述性');
  check(pkg.license, 'license 已声明 (' + pkg.license + ')');
  check(fs.existsSync('LICENSE'), 'LICENSE 文件存在');

  // bundle 契约
  check(pkg.dsh && pkg.dsh.bundle && pkg.dsh.bundle.patch, 'dsh.bundle.patch 已声明');
  check(pkg.dsh && pkg.dsh.client, 'dsh.client 已声明（本插件有 UI）');
  if (pkg.dsh && pkg.dsh.client) {
    check(pkg.dsh.client.platform === 'web', 'dsh.client.platform = web');
    check(Array.isArray(pkg.dsh.client.inject) && pkg.dsh.client.inject.length > 0, 'dsh.client.inject 已声明 UI 依赖');
  }

  // 入口可达
  const main = pkg.main || (pkg.exports && pkg.exports['.']);
  check(main && fs.existsSync(main.replace(/^\.\//, '')), 'main/exports 指向的文件存在 (' + main + ')');
  const clientExport = pkg.exports && pkg.exports['./client'];
  check(clientExport && fs.existsSync(clientExport.replace(/^\.\//, '')), 'exports["./client"] 指向的文件存在');

  // 零依赖
  const deps = pkg.dependencies ? Object.keys(pkg.dependencies) : [];
  check(deps.length === 0, '零运行时依赖', 'warn');
  if (deps.length) warns.push('存在依赖: ' + deps.join(','));

  // topic（官方发现的唯一路径）
  check(Array.isArray(pkg.keywords) && pkg.keywords.includes('dsh-plugin'),
    'keywords 含 dsh-plugin（GitHub topic 的 npm 侧对应）');

  // 不得复用官方核心 row id
  const CORE_IDS = ['tools', 'session', 'llm', 'web', 'permission', 'desktop-shell'];
  const patch = fs.readFileSync('cordis.patch.yml', 'utf8');
  const idMatches = [...patch.matchAll(/^\s*-?\s*id:\s*([A-Za-z0-9_-]+)/gm)].map((m) => m[1]);
  const collisions = idMatches.filter((id) => CORE_IDS.includes(id));
  check(collisions.length === 0, '未复用官方核心 row id（本插件用: ' + idMatches.join(',') + '）');
  if (collisions.length) problems.push('row id 冲突: ' + collisions.join(','));

  // README 必须含安装命令（社区检查器会警告）
  const readme = fs.readFileSync('README.md', 'utf8');
  check(/dsh plugin\s+--profile\s+\w+\s+add/.test(readme), 'README 含 dsh plugin add 示例');
  check(readme.length > 2000, 'README 内容充实 (' + readme.length + ' 字符)');
}

// ---- 3. 文件白名单不应包含开发垃圾 ----
if (pkg && Array.isArray(pkg.files)) {
  const bad = pkg.files.filter((f) => /test|\.mjs$|node_modules|\.tgz/.test(f));
  check(bad.length === 0, 'files 白名单不含测试/脚本产物');
  if (bad.length) problems.push('files 白名单含: ' + bad.join(','));
}

// ---- 4. 编码安全 ----
for (const f of ['package.json', 'locale/zh.json', 'locale/en.json']) {
  if (!fs.existsSync(f)) continue;
  const b = fs.readFileSync(f);
  check(!(b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF), f + ' 无 BOM');
}

// ---- 报告 ----
console.log('=== bundle 契约校验（模拟 dsh.pub / DSH Hub）===\n');
for (const o of ok) console.log('  OK   ' + o);
for (const w of warns) console.log('  WARN ' + w);
for (const p of problems) console.log('  FAIL ' + p);
console.log('');
if (problems.length) {
  console.log(problems.length + ' 个阻塞问题，提交会被拒。');
  process.exit(1);
}
console.log('通过。' + (warns.length ? '（' + warns.length + ' 个警告不阻塞）' : ''));
