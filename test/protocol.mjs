// Invocation-protocol (merged NoShitOutPut) test — the DETECT → CORRECT loop:
//  1) fake-call markers are counted from the two documented families
//  2) a stream containing them sets fakeCallPending for that session
//  3) the NEXT assembly carries [MBFGA NO-FAKE-CALL] exactly once
//  4) footer is appended only on terminal steps (no native tool calls)
//  5) the footer never inflates the token projection's outputChars
//  6) /protocol reports the shit definition + telemetry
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
  // advertise the optional services this fake provides (the plugin probes them now)
  get(name) { return name === 'llm' || name === 'sessionProjections' ? { stub: name } : undefined; },
  on(name, fn) { if (name === 'llm/stream') llmHook = fn; return () => {}; },
};
mod.apply(ctx, { defaultGear: 'moderate' });

const SID = 'sess-proto';
const resolve = () => gearSection.text({ agent: { session: { header: { id: SID } } } });

// ---- 1) stream wrapper: detect markers + footer on terminal step ----
function makeStream(chunks) {
  return (async function* () { for (const c of chunks) yield c; })();
}
async function runStream(chunks, opts) {
  const out = [];
  const s = llmHook({ sessionId: SID, tools: [{ function: { name: 'ask_user_question' } }, { function: { name: 'update_goal' } }], ...(opts || {}) },
    () => makeStream(chunks));
  for await (const c of s) out.push(c);
  return out;
}

if (typeof llmHook === 'function') ok.push('subscribed to llm/stream');
else fail.push('no llm/stream subscription');

// fake call written as text, no native tool calls -> markers detected + footer added
const fakeText = 'I will call the tool now.\n<invoke name="pwsh"><parameter name="command">ls</parameter></invoke>';
const out1 = await runStream([
  { type: 'text-delta', index: 0, text: fakeText },
  { type: 'finish' },
]);
const footer1 = out1.filter((c) => c.type === 'text-delta' && c.text && c.text.includes('[MBFGA]')).map((c) => c.text).join('');
if (footer1.includes('伪调用=有')) ok.push('伪调用标记 -> 页脚报告 伪调用=有');
else fail.push('页脚缺少 伪调用=有: ' + JSON.stringify(footer1));
const m = footer1.match(/标记数=(\d+)/);
if (m && Number(m[1]) >= 3) ok.push('两类标记均计数（共 ' + m[1] + ' 个）');
else fail.push('marker count wrong: ' + JSON.stringify(footer1));

// ---- 2) the next assembly must carry the corrective section, once ----
const a1 = resolve();
if (a1.includes('[MBFGA NO-FAKE-CALL]')) ok.push('next assembly carries [MBFGA NO-FAKE-CALL] (detect -> correct)');
else fail.push('NO-FAKE-CALL not injected after detection');
const a2 = resolve();
if (!a2.includes('[MBFGA NO-FAKE-CALL]')) ok.push('correction is one-shot (cleared after injection)');
else fail.push('correction repeated');

// ---- 3) clean stream: no markers, footer still added on terminal step ----
const out2 = await runStream([{ type: 'text-delta', index: 0, text: 'Normal answer.' }, { type: 'finish' }]);
const footer2 = out2.filter((c) => c.type === 'text-delta' && c.text && c.text.includes('[MBFGA]')).map((c) => c.text).join('');
if (footer2.includes('伪调用=无') && footer2.includes('工具数=2')) ok.push('干净流 -> 伪调用=无，工具数已报告');
else fail.push('clean footer wrong: ' + JSON.stringify(footer2));
if (!resolve().includes('[MBFGA NO-FAKE-CALL]')) ok.push('clean turn does not trigger correction');
else fail.push('false positive correction on clean turn');

// ---- 4) footer suppressed when the step carries native tool calls ----
const out3 = await runStream([
  { type: 'text-delta', index: 0, text: 'working' },
  { type: 'tool-call-delta', index: 1, id: 'call_1' },
  { type: 'block-end', index: 1, block: { type: 'tool-call' } },
  { type: 'finish' },
]);
const footer3 = out3.filter((c) => c.type === 'text-delta' && c.text && c.text.includes('[MBFGA]'));
if (footer3.length === 0) ok.push('footer suppressed on tool-calling step (protects tool_use/tool_result adjacency)');
else fail.push('footer leaked onto tool-calling step');

// ---- 5) purpose-scoped streams bypass inspection ----
const out4 = await runStream([{ type: 'text-delta', index: 0, text: fakeText }, { type: 'finish' }], { purpose: 'summary' });
if (!out4.some((c) => c.type === 'text-delta' && c.text && c.text.includes('[MBFGA]')))
  ok.push('purpose-scoped stream bypasses inspection');
else fail.push('purpose stream was inspected');

// ---- 6) /protocol endpoint ----
const req = { url: '/mbfga/api/protocol', method: 'GET', [Symbol.asyncIterator]() { return { next: async () => ({ done: true }) }; } };
const res = { _b: '', writeHead() {}, end(b) { this._b = b; } };
await handler(req, res);
const p = JSON.parse(res._b);
if (p.ok && p.enabled === true && p.footer === true) ok.push('/protocol reports enabled + footer');
else fail.push('/protocol state wrong: ' + JSON.stringify(p));
if (p.fakeCallCount >= 1 && p.fakeCallInjections >= 1) ok.push('/protocol reports detections + injections');
else fail.push('/protocol counters wrong: ' + JSON.stringify(p));
if (p.shitDefinition && p.shitDefinition.meaning && p.shitDefinition.verdict)
  ok.push('/protocol documents the shit definition');
else fail.push('/protocol shitDefinition missing');

// ---- 7) toggling protocol off stops the section ----
const post = { url: '/mbfga/api/protocol', method: 'POST',
  [Symbol.asyncIterator]() { const c = [Buffer.from(JSON.stringify({ enabled: false }))]; let i = 0; return { next: async () => (i < c.length ? { value: c[i++], done: false } : { done: true }) }; } };
const res2 = { _b: '', writeHead() {}, end(b) { this._b = b; } };
await handler(post, res2);
// verify the toggle through the same instance's endpoint (state is per-instance)
const res3 = { _b: '', writeHead() {}, end(b) { this._b = b; } };
await handler({ url: '/mbfga/api/protocol', method: 'GET', [Symbol.asyncIterator]() { return { next: async () => ({ done: true }) }; } }, res3);
const p2 = JSON.parse(res3._b);
if (p2.enabled === false) ok.push('POST /protocol toggles the protocol section off');
else fail.push('protocol toggle failed: ' + JSON.stringify(p2));

console.log('MBFGA INVOCATION-PROTOCOL TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL PROTOCOL CHECKS PASSED');