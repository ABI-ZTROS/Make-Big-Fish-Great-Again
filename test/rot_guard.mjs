// ROT GUARD test — 2026-12-22 session-e7860373 turn 17 复盘后的加固：
//  1) 伪调用检测扩到 <toolresult>/<function_results>/<function_calls>/<function_call>
//  2) 伪调用里出现「未注册 DSH 工具名」→ 计数（ToolSearch/client_pwsh…）
//  3) 注册过的工具名不算伪调用
//  4) 会话报废风险(rot)：首次伪调用 +45（warn），第二次 +25 → ≥70 condemned
//  5) condemned 后下一次 llm/stream 不再调用模型(next 不会被调)，返回终止提示流
//  6) unknown tool result 也加分
//  7) /rot 端点可读；POST revive 可复位
import { pathToFileURL } from 'node:url';

const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
let gearSection = null, handler = null, llmHook = null, eventHandler = null;
const ctx = {
  systemPrompt: { section(s) { if (s && s.name === 'mbfga:gear') gearSection = s; return () => {}; } },
  tools: { register() { return () => {}; } },
  webServer: { register(o) { handler = o.handler; return () => {}; } },
  effect(fn) { return fn(); },
  get(n) { return (n === 'llm' || n === 'sessionProjections') ? { stub: n } : undefined; },
  on(name, fn) {
    if (name === 'llm/stream') llmHook = fn;
    if (name === 'session/event') eventHandler = fn;
    return () => {};
  },
};
mod.apply(ctx, { defaultGear: 'moderate' });

const tools = [{ function: { name: 'pwsh' } }, { function: { name: 'ask_user_question' } }, { function: { name: 'read' } }];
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
    return { next: async () => done ? { done: true } : (done = true, { done: false, value: Buffer.from(s) }) };
  } };
  const res = { _b: '', writeHead() {}, end(b) { this._b = b; } };
  await handler(req, res);
  return JSON.parse(res._b);
}

// 2026-12-22 turn 17 的真实形态（简化）
const fakeRound = `<toolresult>
<function_results>
<result>
<name>ToolSearch</name>
<output>{"tools":[{"name":"client_read","description":"Read a file"}]}</output>
</result>
</function_results>
<assistant>
档位: 深度进攻 (quite-aggressive)
<function_calls>
<function_call>
<name>client_pwsh</name>
<arguments>{"command":"ls"}</arguments>
</function_call>
</function_calls>`;

const SID = 'sess-rot-test';
const SID2 = 'sess-rot-unknown';

// ---- 1) 伪调用检测（新形态） ----
const out1 = await runStream(SID, [{ type: 'text-delta', index: 0, text: fakeRound }, { type: 'finish' }]);
const footer1 = out1.filter((c) => c.type === 'text-delta' && c.text && c.text.includes('[MBFGA]')).map((c) => c.text).join('');
if (footer1.includes('伪调用=有')) ok.push('turn17 形态 -> 伪调用=有');
else fail.push('turn17 形态未被检测: ' + JSON.stringify(footer1));
if (/标记数=([1-9]\d*)/.test(footer1)) ok.push('标记数 > 0（' + (footer1.match(/标记数=(\d+)/) || [])[1] + '）');
else fail.push('标记数 0');

let rot = await getJson('rot?sessionId=' + SID);
if (rot.current && rot.current.score === 45 && rot.current.level === 'warn') ok.push('首次伪调用 -> 风险 45 / warn');
else fail.push('首次 rot 不对: ' + JSON.stringify(rot.current));
if ((rot.current && rot.current.reasons || []).some((x) => /ToolSearch|client_pwsh/.test(x.why))) ok.push('原因里记录了未注册工具名');
else fail.push('未记录未注册工具名');

// 下一轮装配应带 NO-FAKE-CALL（既有刹车仍在）
const a1 = gearSection.text({ agent: { session: { header: { id: SID } } } });
if (a1.includes('[MBFGA NO-FAKE-CALL]')) ok.push('下一轮仍带 NO-FAKE-CALL 纠正');
else fail.push('NO-FAKE-CALL 未注入');

// ---- 2) 注册过的名字不算未注册 ----
const outReg = await runStream(SID2, [{ type: 'text-delta', index: 0, text: 'just text about <name>pwsh</name>', }, { type: 'finish' }]);
const rot2 = await getJson('rot?sessionId=' + SID2);
if (!rot2.current || rot2.current.score === 0) ok.push('已注册工具名 pwsh 不触发 rot 加分');
else fail.push('注册名被误判: ' + JSON.stringify(rot2.current));

// ---- 3) 第二次伪调用 -> condemned ----
await runStream(SID, [{ type: 'text-delta', index: 0, text: fakeRound }, { type: 'finish' }]);
rot = await getJson('rot?sessionId=' + SID);
if (rot.current && rot.current.score >= 70 && rot.current.level === 'condemned' && rot.current.condemnedAt > 0)
  ok.push('第二次伪调用 -> 风险 ' + rot.current.score + ' / condemned');
else fail.push('condemned 未触发: ' + JSON.stringify(rot.current));
if (rot.condemnedCount >= 1) ok.push('/rot 报告 condemnedCount');

// ---- 4) condemned 后 llm/stream 短路：next 不应被调用 ----
let nextCalled = false;
const outTerm = [];
for await (const c of llmHook({ sessionId: SID, tools }, () => { nextCalled = true; return makeStream([{ type: 'text-delta', index: 0, text: 'SHOULD NOT HAPPEN' }, { type: 'finish' }]); })) outTerm.push(c);
if (!nextCalled) ok.push('condemned 会话不再调用模型（next 未调用）');
else fail.push('condemned 后仍然调用了模型');
const termText = outTerm.filter((c) => c.type === 'text-delta').map((c) => c.text).join('');
if (termText.includes('会话报废警告') && termText.includes('难以通过 Prompt 抢救')) ok.push('返回了终止提示流');
else fail.push('终止提示缺失: ' + termText.slice(0, 200));
if (outTerm[outTerm.length - 1].type === 'finish') ok.push('终止流以 finish 收尾');
else fail.push('终止流缺 finish');

// ---- 5) unknown tool result 加分 ----
eventHandler({ id: 'sess-rot-unknown2' }, { type: 'tool/result', data: { error: { code: 'UNKNOWN_TOOL' }, message: { content: [{ type: 'text', text: 'Error: unknown tool "run_mcp"' }] } } });
const rotU = await getJson('rot?sessionId=sess-rot-unknown2');
if (rotU.current && rotU.current.score === 15) ok.push('unknown tool result -> +15');
else fail.push('unknown tool 未加分: ' + JSON.stringify(rotU.current));

// ---- 6) POST revive -> 20 分钟豁免期（不是清零重来） ----
// 1.2.0 起 revive 语义变更：保留风险分、授予抢救窗口。清零重来会让已经报废的
// 上下文被无限延长，等于取消熔断。详细断言见 test/rot_exempt.mjs。
const rv = await postJson('rot', { action: 'revive', sessionId: SID });
if (rv.ok) {
  const rot3 = await getJson('rot?sessionId=' + SID);
  const c3 = rot3.current || {};
  if (c3.score === 70 && c3.level === 'exempt' && c3.exempt === true && c3.revives === 1)
    ok.push('revive 进入豁免期（分数保留 70 / level=exempt / revives=1）');
  else fail.push('revive 语义不符: ' + JSON.stringify({ s: c3.score, l: c3.level, e: c3.exempt, r: c3.revives }));
  if (typeof c3.exemptRemainingMs === 'number' && c3.exemptRemainingMs > 19 * 60 * 1000)
    ok.push('豁免剩余 ≈ 20 分钟');
  else fail.push('豁免剩余时间异常: ' + c3.exemptRemainingMs);
} else fail.push('revive 请求失败');

// ---- 7) 正常流不触发 ----
const SID3 = 'sess-rot-clean';
await runStream(SID3, [{ type: 'text-delta', index: 0, text: 'Normal answer.' }, { type: 'finish' }]);
const rotC = await getJson('rot?sessionId=' + SID3);
if (!rotC.current || rotC.current.score === 0) ok.push('干净流不产生 rot 分');
else fail.push('干净流被加分: ' + JSON.stringify(rotC.current));

console.log('ROT GUARD TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL ROT GUARD CHECKS PASSED');
