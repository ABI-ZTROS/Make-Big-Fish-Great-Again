// 重载宿主入口测试: /reload 保存全部运行时状态(档位/授权/计量/prompt 覆盖)到
// DSH_PROFILE_DIR/mbfga-state.json, 然后重新 apply(模拟重启后的新进程)能自动恢复。
import { pathToFileURL } from 'node:url';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { join } from 'node:path';

const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const tmp = fs.mkdtempSync(join(os.tmpdir(), 'mbfga-reload-'));
process.env.DSH_PROFILE_DIR = tmp;

const ok = [], fail = [];

let _section = null;
function boot() {
  let handler = null;
  const ctx = {
    systemPrompt: { section(s) { if (s && s.name === 'mbfga:gear') _section = s; return () => {}; } },
    tools: { register() {} },
    webServer: { register(o) { handler = o.handler; return () => {}; } },
    effect(fn) { return fn(); },
  };
  return { ctx, getHandler: () => handler, getSection: () => _section };
}

async function call(handler, method, action, body) {
  const req = {
    url: '/mbfga/api/' + action, method,
    [Symbol.asyncIterator]() {
      const chunks = body ? [Buffer.from(JSON.stringify(body))] : [];
      let i = 0;
      return { next: () => Promise.resolve(i < chunks.length ? { value: chunks[i++], done: false } : { value: undefined, done: true }) };
    },
  };
  const res = { _status: 0, _body: '', writeHead(s) { this._status = s; }, end(s) { this._body = s; } };
  await handler(req, res);
  let p = null; try { p = res._body ? JSON.parse(res._body) : null; } catch (e) { p = res._body; }
  return { status: res._status, payload: p };
}

// ── 第一进程: 设置一台/一个授权/几次计量, 然后 /reload 保存 ──
const mod1 = await import(pathToFileURL(w + '/lib/index.js').href + '');
process.env.DSH_PROFILE_DIR = tmp;
const b1 = boot();
mod1.apply(b1.ctx, { defaultGear: 'slightly-aggressive' });
const h1 = b1.getHandler();
// 装配触发计量
const sid = 'sess-reload-P';
const prompt = b1.getSection().text({ agent: { session: { header: { id: sid } } } });
if (typeof prompt === 'string' && prompt.length > 0) ok.push('assembly produced prompt') ; else fail.push('assembly produced no prompt');
// /reload 应该保存
const r = await call(h1, 'POST', 'reload', {});
if (r.status === 200 && r.payload && r.payload.ok && r.payload.saved === true) ok.push('/reload saved state file');
else fail.push('/reload did not save: ' + JSON.stringify(r.payload));
if (r.payload && r.payload.message) ok.push('/reload returns restart guidance message');

// 验证状态文件确实写了
const stFile = join(tmp, 'mbfga-state.json');
if (fs.existsSync(stFile)) {
  ok.push('mbfga-state.json exists');
  const st = JSON.parse(fs.readFileSync(stFile, 'utf8'));
  if (st.sessionGear && Array.isArray(st.sessionGear)) ok.push('state file has sessionGear array');
  else fail.push('state file missing sessionGear');
} else fail.push('mbfga-state.json missing');

// ── 第二进程(模拟重启): 用 ?v=N 拿到全新模块实例 → 自动恢复 ──
process.env.DSH_PROFILE_DIR = tmp;
const mod2 = await import(pathToFileURL(w + '/lib/index.js').href + '?v=' + Date.now());
const b2 = boot();
mod2.apply(b2.ctx, { defaultGear: 'slightly-aggressive' });
const h2 = b2.getHandler();
// 恢复后 meter 里应有该会话
const m = await call(h2, 'GET', 'meter', null);
if (m.status === 200 && m.payload && m.payload.summary && m.payload.summary[sid]) {
  ok.push('second process restored meter for ' + sid);
} else fail.push('meter not restored in second process: ' + JSON.stringify(m.payload && m.payload.summary));
// restored event audit
const ad = await call(h2, 'GET', 'audit', null);
if (ad.payload && ad.payload.events && ad.payload.events.some((e) => e.event === 'state-restored')) {
  ok.push('state-restored audited on boot');
} else fail.push('state-restored audit missing: ' + JSON.stringify(ad.payload && ad.payload.events && ad.payload.events.map((e) => e.event)));

// 清理
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
console.log('MBFGA RELOAD/STATE-RESTORE TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL RELOAD CHECKS PASSED');