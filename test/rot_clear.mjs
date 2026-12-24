// 验证 /rot 的 clear 动作：能否真正把 rot 记录抹掉（含分数/伪调用次数/exempt）。
// 背景：2026-12-24 用户要求清除某会话的全部标记。rot 只存在宿主内存（runtime.rot），
// saveState/restoreState 都不含它，所以既要能 reload 清空，也要有显式 clear 入口。
import { pathToFileURL } from 'node:url';

const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
let handler = null, llmHook = null;
const ctx = {
  systemPrompt: { section() { return () => {}; } },
  tools: { register() { return () => {}; } },
  webServer: { register(o) { handler = o.handler; return () => {}; } },
  effect(fn) { return fn(); },
  get(n) { return (n === 'llm' || n === 'sessionProjections') ? { stub: n } : undefined; },
  on(name, fn) { if (name === 'llm/stream') llmHook = fn; return () => {}; },
};
mod.apply(ctx, { defaultGear: 'moderate' });

const tools = [{ function: { name: 'pwsh' } }];
const fakeRound = '<toolresult>\n<function_results>\n<name>ToolSearch</name>\n</function_results>';
function makeStream(chunks) { return (async function* () { for (const c of chunks) yield c; })(); }
async function runStream(sid, chunks) {
  const out = [];
  for await (const c of llmHook({ sessionId: sid, tools }, () => makeStream(chunks))) out.push(c);
  return out;
}
async function getJson(path) {
  const req = { url: '/mbfga/api/' + path, method: 'GET', [Symbol.asyncIterator]() { return { next: async () => ({ done: true }) }; } };
  const res = { _b: '', writeHead() {}, end(b) { this._b = b; } };
  await handler(req, res);
  return JSON.parse(res._b);
}
async function postJson(path, body) {
  const req = { url: '/mbfga/api/' + path, method: 'POST', [Symbol.asyncIterator]() {
    const s = JSON.stringify(body || {}); let done = false;
    return { next: async () => (done ? { done: true } : ((done = true), { done: false, value: Buffer.from(s) })) };
  } };
  const res = { _b: '', writeHead() {}, end(b) { this._b = b; } };
  await handler(req, res);
  return JSON.parse(res._b);
}

const SID = 'sess-clear-target';
const OTHER = 'sess-clear-bystander';

// 1) 把 SID 打到 condemned + exempt；OTHER 只加分
await runStream(SID, [{ type: 'text-delta', index: 0, text: fakeRound }, { type: 'finish' }]);
await runStream(SID, [{ type: 'text-delta', index: 0, text: fakeRound }, { type: 'finish' }]);
await postJson('rot', { action: 'revive', sessionId: SID });
await runStream(OTHER, [{ type: 'text-delta', index: 0, text: fakeRound }, { type: 'finish' }]);

let r = await getJson('rot?sessionId=' + SID);
if (r.current && r.current.level === 'exempt' && r.current.score === 70)
  ok.push('清除前：SID 处于 exempt / 70 分');
else fail.push('清除前状态不符: ' + JSON.stringify(r.current && { l: r.current.level, s: r.current.score }));

const before = await getJson('rot');
if (before.sessions[SID] && before.sessions[OTHER])
  ok.push('清除前：两条记录都在（目标 + 旁观者）');
else fail.push('清除前记录不全');

// 2) clear 指定会话
const cl = await postJson('rot', { action: 'clear', sessionId: SID });
if (cl.ok) ok.push('clear 请求返回 ok');
else fail.push('clear 请求失败');

r = await getJson('rot?sessionId=' + SID);
if (!r.current) ok.push('清除后：SID 记录已彻底删除（current=null）');
else fail.push('清除后 SID 记录仍在: ' + JSON.stringify(r.current));

const after = await getJson('rot');
if (!after.sessions[SID]) ok.push('清除后：sessions 里不再有 SID');
else fail.push('清除后 sessions 仍含 SID');
if (after.sessions[OTHER]) ok.push('清除后：旁观者记录未受影响（只清指定会话）');
else fail.push('clear 误删了其它会话');

// 3) 清除后该会话不再被熔断短路
let nextCalled = false;
for await (const c of llmHook({ sessionId: SID, tools }, () => { nextCalled = true; return makeStream([{ type: 'text-delta', index: 0, text: 'ok' }, { type: 'finish' }]); })) { /* drain */ }
if (nextCalled) ok.push('清除后：模型被正常调用（熔断解除）');
else fail.push('清除后仍被短路');

// 4) clear 不传 sessionId -> 清空全部
const clAll = await postJson('rot', { action: 'clear' });
const all = await getJson('rot');
if (clAll.ok && Object.keys(all.sessions).length === 0)
  ok.push('clear 不带 sessionId -> 全部清空');
else fail.push('全部清空失败，剩余: ' + Object.keys(all.sessions).join(','));

// 5) 清除后重新触发伪调用，仍能重新计分（不是把防护废掉）
await runStream(SID, [{ type: 'text-delta', index: 0, text: fakeRound }, { type: 'finish' }]);
const re = await getJson('rot?sessionId=' + SID);
if (re.current && re.current.score === 45)
  ok.push('清除后重新触发：从 45 重新计分（防护仍在）');
else fail.push('清除后计分异常: ' + JSON.stringify(re.current && re.current.score));

console.log('ROT CLEAR TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL ROT CLEAR CHECKS PASSED');
