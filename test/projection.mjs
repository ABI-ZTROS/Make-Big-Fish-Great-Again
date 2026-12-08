// Test the mbfgaTokens session projection: real provider token counts from
// assistant/message usage, char fallback estimate when usage absent, and
// tool/turn counting.
import { pathToFileURL } from 'node:url';

const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
const registrations = {};
const registry = {
  register(def) { registrations[def.key] = def; },
  stateOf() { throw new Error('stateOf not available in unit test'); },
};
let section = null;
let tool = null;
let handler = null;
const ctx = {
  systemPrompt: { section(s) { section = s; return () => {}; } },
  tools: { register(t) { tool = t; return () => {}; } },
  webServer: { register(o) { handler = o.handler; return () => {}; } },
  sessionProjections: registry,
  effect(fn) { return fn(); },
};
mod.apply(ctx, {});

if (!registrations['mbfgaTokens']) fail.push('mbfgaTokens projection not registered');
else ok.push('mbfgaTokens projection registered');

const def = registrations['mbfgaTokens'];
if (def) {
  let st = def.init();
  // assistant/message with provider usage
  st = def.apply(st, { type: 'assistant/message', time: 1000, data: { usage: { inputTokens: 120, outputTokens: 340 }, message: { content: [{ type: 'text', text: 'hello world' }] } } });
  if (st.outputTokensReal === 340 && st.inputTokens === 120) ok.push('counts real inputTokens=120 outputTokens=340 from usage');
  else fail.push('wrong usage count: ' + JSON.stringify({ it: st.inputTokens, ot: st.outputTokensReal }));

  // second assistant/message WITHOUT usage -> char fallback
  st = def.apply(st, { type: 'assistant/message', time: 2000, data: { message: { content: [{ type: 'text', text: '你好世界这是一次没有usage的记录' }] } } });
  if (st.outputChars > 0 && st.assistantMessages === 2) ok.push('char fallback + message count on usage-less record');
  else fail.push('char fallback failed: ' + JSON.stringify({ oc: st.outputChars, am: st.assistantMessages }));

  // tool call/result + turn end
  st = def.apply(st, { type: 'tool/call', time: 3000 });
  st = def.apply(st, { type: 'tool/result', time: 4000 });
  st = def.apply(st, { type: 'turn/end', time: 5000 });
  if (st.toolCalls === 1 && st.toolResults === 1 && st.turnCount === 1) ok.push('tool call/result and turn counted');
  else fail.push('tool/turn counting wrong: ' + JSON.stringify({ tc: st.toolCalls, tr: st.toolResults, tn: st.turnCount }));

  // wire view: preferred real output tokens when present
  const view = def.wire.view(st);
  if (view.estimatedOutputTokens === st.outputTokensReal && view.source === 'usage') ok.push('wire view prefers real output tokens');
  else fail.push('wire view estimate: ' + JSON.stringify(view));

  // message-level records accumulated
  if (Array.isArray(view.messages) && view.messages.length === 2 && view.messages[0].outputTokensReal === 340)
    ok.push('wire view carries per-message records (usage one first)');
  else fail.push('messages records wrong: ' + JSON.stringify(view.messages));

  // view on usage-less (estimate path): outputTokensReal 0 -> estimate from chars
  const st2 = def.init();
  const st2v = def.apply(st2, { type: 'assistant/message', time: 1, data: { message: { content: [{ type: 'text', text: 'abcdefghi' }] } } });
  const v2 = def.wire.view(st2v);
  if (v2.outputTokensReal === 0 && v2.source === 'estimate' && v2.estimatedOutputTokens > 0) ok.push('estimate path when no usage (source=estimate)');
  else fail.push('estimate view: ' + JSON.stringify(v2));
}

console.log('MBFGA TOKENS PROJECTION TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL TOKENS PROJECTION CHECKS PASSED');