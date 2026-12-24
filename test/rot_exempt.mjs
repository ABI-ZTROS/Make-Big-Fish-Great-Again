// ROT EXEMPT test — 报废会话「紧急启用」后的 20 分钟抢救窗口：
//  1) 伪调用两次 -> 45 -> 70 condemned
//  2) condemned 时 llm/stream 短路（next 不被调用），返回终止流
//  3) POST /rot {action:'revive'} -> level=exempt，剩余 ≈ 20 分钟，revives=1
//  4) 豁免期内 llm/stream 真的调用模型（next 被调用），并在终结步追加同款血红提示
//  5) 提示只发一次；文本含「豁免 / 剩余 / 20」
//  6) 豁免期内 rotAdd 冻结 —— 再来一次伪调用分数不涨（仍是 70）
//  7) 豁免不等于放任：伪调用仍会设置 fakeCallPending（下一轮仍纠正）
//  8) /health 报 rot.exempt 与 exemptPeriodMs
import { pathToFileURL } from 'node:url';

const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
let gearSection = null, handler = null, llmHook = null;
const ctx = {
  systemPrompt: { section(s) { if (s && s.name === 'mbfga:gear') gearSection = s; return () => {}; } },
  tools: { register() { return () => {}; } },
  webServer: { register(o) { handler = o.handler; return () => {}; } },
  effect(fn) { return fn(); },
  get(n) { return (n === 'llm' || n === 'sessionProjections') ? { stub: n } : undefined; },
  on(name, fn) {
    if (name === 'llm/stream') llmHook = fn;
    return () => {};
  },
};
mod.apply(ctx, { defaultGear: 'moderate' });

const tools = [{ function: { name: 'pwsh' } }, { function: { name: 'read' } }];
const fakeRound = '<toolresult>\n<function_results>\n<name>ToolSearch</name>\n</function_results>\n<function_calls>\n<function_call><name>client_pwsh</name></function_call>\n</function_calls>';

function makeStream(chunks) { return (async function* () { for (const c of chunks) yield c; })(); }

async function runStream(sid, chunks) {
  let nextCalled = false;
  const out = [];
  const gen = llmHook({ sessionId: sid, tools }, () => { nextCalled = true; return makeStream(chunks); });
  for await (const c of gen) out.push(c);
  return { out, nextCalled };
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

function textOf(out) {
  return out.filter((c) => c.type === 'text-delta' && typeof c.text === 'string').map((c) => c.text).join('\n');
}

const SID = 'sess-exempt-1';
const TERMINAL_MARK = '会话报废警告';
const EXEMPT_MARK = '会话报废豁免';

// ---- 1) 两次伪调用 -> condemned ----
await runStream(SID, [{ type: 'text-delta', index: 0, text: fakeRound }, { type: 'finish' }]);
await runStream(SID, [{ type: 'text-delta', index: 0, text: fakeRound }, { type: 'finish' }]);

let rot = await getJson('rot?sessionId=' + SID);
if (rot.current && rot.current.score === 70 && rot.current.level === 'condemned')
  ok.push('两次伪调用 -> 70 / condemned');
else fail.push('未达到 condemned: ' + JSON.stringify(rot.current && { s: rot.current.score, l: rot.current.level }));

// ---- 2) condemned 时短路，next 不被调用 ----
const t1 = await runStream(SID, [{ type: 'text-delta', index: 0, text: 'SHOULD NOT RUN' }, { type: 'finish' }]);
if (!t1.nextCalled) ok.push('condemned 时模型未被调用（next 未触发）');
else fail.push('condemned 时仍调用了模型');
if (textOf(t1.out).includes(TERMINAL_MARK)) ok.push('返回终止提示流');
else fail.push('未返回终止提示流');

// ---- 3) revive -> exempt，剩余 ≈ 20 分钟 ----
const rv = await postJson('rot', { action: 'revive', sessionId: SID });
rot = await getJson('rot?sessionId=' + SID);
const cur = rot.current || {};
if (cur.level === 'exempt' && cur.exempt === true)
  ok.push('revive 后等级为 exempt');
else fail.push('revive 后等级不是 exempt: ' + JSON.stringify({ l: cur.level, e: cur.exempt }));
if (cur.revives === 1) ok.push('revives 计数 = 1');
else fail.push('revives 计数错: ' + cur.revives);

const remain = typeof cur.exemptRemainingMs === 'number' ? cur.exemptRemainingMs : -1;
const expect = 20 * 60 * 1000;
if (remain > expect - 5000 && remain <= expect)
  ok.push('豁免剩余 ≈ 20 分钟（' + Math.round(remain / 1000) + 's）');
else fail.push('豁免剩余不符: ' + remain);
if (rot.exemptPeriodMs === expect) ok.push('/rot 报 exemptPeriodMs = 20min');
else fail.push('exemptPeriodMs 错: ' + rot.exemptPeriodMs);
if (rot.exemptCount >= 1) ok.push('/rot 报 exemptCount >= 1');
else fail.push('exemptCount 未统计');
if (rv && rv.ok) ok.push('revive 请求返回 ok');
else fail.push('revive 请求失败');

// ---- 4) 豁免期内真的调用模型，并追加同款血红提示 ----
const t2 = await runStream(SID, [{ type: 'text-delta', index: 0, text: '正常回答。' }, { type: 'finish' }]);
if (t2.nextCalled) ok.push('豁免期内模型被正常调用（next 触发）');
else fail.push('豁免期内模型仍被拦截');
const txt2 = textOf(t2.out);
if (txt2.includes(EXEMPT_MARK)) ok.push('终结步追加了豁免期提示');
else fail.push('缺少豁免期提示: ' + txt2.slice(0, 200));
if (txt2.includes('剩余') && txt2.includes('20'))
  ok.push('提示含「剩余」与「20」分钟');
else fail.push('提示文本缺少剩余时间信息');
if (txt2.includes('> [MBFGA 会话报废豁免]') && !txt2.includes('```math'))
  ok.push('提示为纯文本引用（不依赖 KaTeX 渲染）');
else fail.push('提示不是纯文本形态: ' + txt2.slice(0, 160));
if (!txt2.includes(TERMINAL_MARK)) ok.push('豁免期内不出现终止话术');
else fail.push('豁免期内仍出现终止话术');

// ---- 5) 完整说明只发一次，之后每轮发一行纯文本倒计时 ----
const t3 = await runStream(SID, [{ type: 'text-delta', index: 0, text: '第二轮回答。' }, { type: 'finish' }]);
const txt3 = textOf(t3.out);
if (!txt3.includes(EXEMPT_MARK)) ok.push('完整豁免说明只发一次（第二轮不再重复）');
else fail.push('完整豁免说明被重复追加');
if (txt3.includes('MBFGA 豁免中') && txt3.includes('剩余'))
  ok.push('第二轮起每轮发纯文本倒计时（不依赖客户端组件）');
else fail.push('倒计时未出现在第二轮: ' + txt3.slice(0, 160));

// ---- 6) 豁免期内分数冻结 ----
await runStream(SID, [{ type: 'text-delta', index: 0, text: fakeRound }, { type: 'finish' }]);
const rotF = await getJson('rot?sessionId=' + SID);
if (rotF.current && rotF.current.score === 70)
  ok.push('豁免期内 rotAdd 冻结，分数仍为 70（不重新开始）');
else fail.push('豁免期内分数被改动: ' + (rotF.current && rotF.current.score));

// ---- 7) 豁免不等于放任：伪调用仍设置纠正待办 ----
const rotP = await getJson('protocol');
if ((rotP.pendingSessions || []).includes(SID)) ok.push('豁免期内伪调用仍登记待纠正（NO-FAKE-CALL 不放弃）');
else fail.push('豁免期内伪调用未登记待纠正');

// ---- 8) /health 报豁免统计 ----
const health = await getJson('health');
if (health.rot && health.rot.exempt >= 1 && health.rot.exemptPeriodMs === expect)
  ok.push('/health 报 rot.exempt 与 exemptPeriodMs');
else fail.push('/health 豁免统计缺失: ' + JSON.stringify(health.rot));

console.log('ROT EXEMPT TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL ROT EXEMPT CHECKS PASSED');
