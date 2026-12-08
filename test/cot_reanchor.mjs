// Dynamic anti-litigation re-anchor test — covers BOTH detection paths:
//   A) weighted density (doubt words AND two-way hedging words)
//   B) short-burst churn (terse blocks repeatedly re-choosing an option)
// plus cooldown suppression and /meter telemetry.
import { pathToFileURL } from 'node:url';

const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
let gearSection = null;
let handler = null;
let eventHandler = null;

const ctx = {
  systemPrompt: { section(s) { if (s && s.name === 'mbfga:gear') gearSection = s; return () => {}; } },
  tools: { register() { return () => {}; } },
  webServer: { register(o) { handler = o.handler; return () => {}; } },
  effect(fn) { return fn(); },
  on(name, fn) { if (name === 'session/event') eventHandler = fn; return () => {}; },
};
mod.apply(ctx, { defaultGear: 'moderate' });

const resolve = (sid) => gearSection.text({ agent: { session: { header: { id: sid } } } });
function emit(sid, text) {
  eventHandler({ id: sid, header: { id: sid } }, {
    type: 'assistant/message', time: Date.now(),
    data: { message: { content: [{ type: 'reasoning', text }] } },
  });
}

if (typeof eventHandler === 'function') ok.push('subscribed to ctx.on("session/event")');
else fail.push('no session/event subscription');

// ---- case 1: light, verified reasoning must NOT trigger ----
const S1 = 'sess-light';
const light = ('已确认 X 通过工具验证，继续实施构建与测试，结果写入笔记。').repeat(40);
emit(S1, light);
if (!resolve(S1).includes('[MBFGA RE-ANCHOR]')) ok.push('case1 light reasoning -> no re-anchor');
else fail.push('case1 re-anchor fired on light reasoning');

// ---- case 2: doubt-word heavy -> density path triggers ----
const S2 = 'sess-doubt';
const doubtHeavy = ('等等，我需要再确认一下。不确定这个是不是对的，wait, not sure, double-check. ').repeat(30);
emit(S2, doubtHeavy);
emit(S2, doubtHeavy);
if (resolve(S2).includes('[MBFGA RE-ANCHOR]')) ok.push('case2 doubt-heavy -> density path re-anchor');
else fail.push('case2 doubt-heavy did NOT trigger');

// ---- case 3: two-way hedging ONLY (no doubt words) must also trigger ----
const S3 = 'sess-conflict';
const conflictOnly = ('也许 screen_observe 会重连。或者直接截图看。或者不依赖 UI，试试看。但是也可能不行。').repeat(40);
emit(S3, conflictOnly);
emit(S3, conflictOnly);
if (resolve(S3).includes('[MBFGA RE-ANCHOR]')) ok.push('case3 hedging-only -> counted (conflict words weigh in)');
else fail.push('case3 hedging-only NOT counted — detection blind spot');

// ---- case 4: short-burst churn path (terse blocks re-choosing an option) ----
const S4 = 'sess-burst';
const burst = ('也许再试一次 screen_observe，或者直接截图看，或者换条路走，但是也可能不行，试试看别的入口。').repeat(5);
for (let i = 0; i < 4; i++) emit(S4, burst + ' ' + i);
if (resolve(S4).includes('[MBFGA RE-ANCHOR]')) ok.push('case4 short-burst churn -> burst path re-anchor');
else fail.push('case4 short-burst churn NOT detected');

// ---- case 5: cooldown suppression right after an injection ----
if (!resolve(S4).includes('[MBFGA RE-ANCHOR]')) ok.push('case5 immediate second assembly suppressed (cooldown + window reset)');
else fail.push('case5 re-anchor repeated too soon');

// ---- case 5b: ENGLISH churn (hmm / actually / but wait / maybe) must also count ----
const S7 = 'sess-en';
const enChurn = ('Hmm, but wait — I think the path might be wrong. Actually, maybe the gateway handles it. Let me reconsider; perhaps it is the token. Or maybe I should re-read the config. Not sure. ');
emit(S7, enChurn.repeat(12));
if (resolve(S7).includes('[MBFGA RE-ANCHOR]')) ok.push('case5b English churn (hmm/actually/but wait/maybe) -> detected');
else fail.push('case5b English churn NOT detected — en coverage gap');

// ---- case 6: privilege wall + elevation hunting -> forced ASK ----
const S5 = 'sess-priv';
emit(S5, 'Access denied。这个进程杀不掉，试试 runas 提权，或者用 -Verb RunAs 起一个管理员进程，再不行 schtasks 计划任务拉起来。');
if (resolve(S5).includes('[MBFGA PRIVILEGE WALL]')) ok.push('case6 access-denied + elevation hunting -> PRIVILEGE WALL ask injected');
else fail.push('case6 privilege-wall ask NOT injected');

// ---- case 7: privilege wall alone (no elevation route) must NOT trigger ----
const S6 = 'sess-priv-clean';
emit(S6, 'Access denied：该进程受保护，需要管理员权限才能操作。');
if (!resolve(S6).includes('[MBFGA PRIVILEGE WALL]')) ok.push('case7 access-denied without elevation hunting -> no ask (no false positive)');
else fail.push('case7 false positive: ask fired without elevation hunting');

// ---- case 8: privilege ask is one-shot (cleared after injection) ----
if (!resolve(S5).includes('[MBFGA PRIVILEGE WALL]')) ok.push('case8 privilege ask is one-shot (cleared after inject)');
else fail.push('case8 privilege ask repeated');

// ---- case 9: read-loop brake (same file reread past threshold) ----
function emitTool(sid, name, args) {
  eventHandler({ id: sid, header: { id: sid } }, {
    type: 'assistant/message', time: Date.now(),
    data: { message: { content: [{ type: 'tool-call', name, arguments: JSON.stringify(args) }] } },
  });
}
const S8 = 'sess-readloop';
for (let i = 0; i < 6; i++) emitTool(S8, 'read', { file_path: 'D:/proj/LocalGateway.cs' });
if (resolve(S8).includes('[MBFGA READ-ONCE]')) ok.push('case9 same file reread 6x -> READ-ONCE brake');
else fail.push('case9 read-loop brake NOT injected');
if (!resolve(S8).includes('[MBFGA READ-ONCE]')) ok.push('case9b read-loop brake is one-shot per path');
else fail.push('case9b read-loop brake repeated');

// ---- case 10: single reads must NOT trigger ----
const S9 = 'sess-single-read';
emitTool(S9, 'read', { file_path: 'D:/proj/Store.cs' });
emitTool(S9, 'read', { file_path: 'D:/proj/Models.cs' });
if (!resolve(S9).includes('[MBFGA READ-ONCE]')) ok.push('case10 distinct single reads -> no brake (no false positive)');
else fail.push('case10 false positive on single reads');

// ---- case 11: /meter exposes enriched telemetry ----
(async () => {
  const req = { url: '/mbfga/api/meter', method: 'GET', [Symbol.asyncIterator]() { return { next: async () => ({ done: true }) }; } };
  const res = { _s: 0, _b: '', writeHead(s) { this._s = s; }, end(b) { this._b = b; } };
  await handler(req, res);
  let p = null; try { p = JSON.parse(res._b); } catch {}
  const c = p && p.cot;
  if (c && c.reanchorInjected >= 3 && c.privAskInjected >= 1 && c.readOnceInjected >= 1 && c.conflictWeight > 0 && c.burstRule && Array.isArray(c.sessions)) {
    ok.push('/meter cot telemetry: reanchor=' + c.reanchorInjected + ', privAsk=' + c.privAskInjected + ', readOnce=' + c.readOnceInjected);
  } else fail.push('/meter cot telemetry incomplete: ' + JSON.stringify(c));
  const anyConflict = c && c.sessions.some((x) => x.conflictHits > 0);
  if (anyConflict) ok.push('telemetry records conflictHits (hedging counted)');
  else fail.push('telemetry missing conflictHits');

  console.log('MBFGA COT RE-ANCHOR TEST');
  if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
  ok.forEach((x) => console.log('  \u2713 ' + x));
  console.log('ALL COT RE-ANCHOR CHECKS PASSED');
})();