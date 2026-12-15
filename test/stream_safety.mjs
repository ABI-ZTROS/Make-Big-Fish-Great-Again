// 压力测试：流包装器在异常/中止场景下是否会吞掉错误或破坏流。
// 这是「对话莫名停止」最可疑的 MBFGA 侧嫌疑点。
import { pathToFileURL } from 'node:url';
const w = 'D:/Documents/deepseek-harness/default-workspace/Make Big Fish Geaat Again';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
let llmHook = null;
const ctx = {
  systemPrompt: { section() { return () => {}; } },
  tools: { register() { return () => {}; } },
  webServer: { register() { return () => {}; } },
  effect(fn) { return fn(); },
  on(n, f) { if (n === 'llm/stream') llmHook = f; return () => {}; },
  get(n) { return n === 'llm' || n === 'sessionProjections' ? { stub: n } : undefined; },
};
mod.apply(ctx, {});

const opts = { sessionId: 's', tools: [] };

// ---- 1) 底层流抛错：包装器必须把错误原样传播，不能吞掉 ----
{
  const bad = (async function* () {
    yield { type: 'text-delta', index: 0, text: 'partial' };
    throw new Error('upstream network died');
  })();
  const out = [];
  let caught = null;
  try {
    for await (const c of llmHook(opts, () => bad)) out.push(c);
  } catch (e) { caught = e.message; }
  if (caught === 'upstream network died') ok.push('底层流异常被原样传播（未吞掉）');
  else fail.push('异常被吞或改写: ' + caught);
  if (out.length === 1) ok.push('异常前的 chunk 已正常透传');
  else fail.push('chunk 丢失: 收到 ' + out.length + ' 个');
}

// ---- 2) 消费者提前 break：必须能正常收尾，不挂起 ----
{
  const long = (async function* () {
    for (let i = 0; i < 100; i++) yield { type: 'text-delta', index: 0, text: 'x' };
    yield { type: 'finish' };
  })();
  let n = 0;
  const started = Date.now();
  for await (const c of llmHook(opts, () => long)) { n++; if (n >= 5) break; }
  const elapsed = Date.now() - started;
  if (n === 5 && elapsed < 2000) ok.push('消费者提前 break 时包装器正常收尾（未挂起，' + elapsed + 'ms）');
  else fail.push('break 行为异常: n=' + n + ' elapsed=' + elapsed);
}

// ---- 3) 空流：必须安全结束 ----
{
  const empty = (async function* () {})();
  let n = 0;
  try { for await (const c of llmHook(opts, () => empty)) n++; } catch (e) { fail.push('空流抛错: ' + e.message); }
  if (n === 0) ok.push('空流安全结束');
}

// ---- 4) 只有 finish 无文本：footer 应正常追加 ----
{
  const onlyFinish = (async function* () { yield { type: 'finish' }; })();
  const out = [];
  for await (const c of llmHook(opts, () => onlyFinish)) out.push(c);
  const hasFooter = out.some((c) => c.type === 'text-delta' && c.text && c.text.includes('[MBFGA]'));
  if (hasFooter) ok.push('纯 finish 流也能追加 footer');
  else fail.push('纯 finish 流未追加 footer');
  // finish 必须仍在最后
  if (out[out.length - 1].type === 'finish') ok.push('finish 仍是最后一个 chunk（顺序未被破坏）');
  else fail.push('finish 不在末尾，实际: ' + out[out.length - 1].type);
}

// ---- 5) purpose 流：必须完全原样返回，不加 footer ----
{
  const raw = (async function* () {
    yield { type: 'text-delta', index: 0, text: 'summary' };
    yield { type: 'finish' };
  })();
  const out = [];
  for await (const c of llmHook({ ...opts, purpose: 'summary' }, () => raw)) out.push(c);
  const hasFooter = out.some((c) => c.text && String(c.text).includes('[MBFGA]'));
  if (!hasFooter) ok.push('purpose 流原样透传（不加 footer）');
  else fail.push('purpose 流被污染');
}

// ---- 6) 工具调用流：footer 必须被抑制（保护 tool_use/tool_result 相邻性）----
{
  const toolStream = (async function* () {
    yield { type: 'text-delta', index: 0, text: 'working' };
    yield { type: 'tool-call-delta', index: 1, id: 'call_x' };
    yield { type: 'block-end', index: 1, block: { type: 'tool-call' } };
    yield { type: 'finish' };
  })();
  const out = [];
  for await (const c of llmHook(opts, () => toolStream)) out.push(c);
  const footer = out.filter((c) => c.type === 'text-delta' && c.text && c.text.includes('[MBFGA]'));
  if (footer.length === 0) ok.push('工具调用流不追加 footer（不破坏消息序列）');
  else fail.push('工具调用流被插入 footer，可能破坏 tool_use/tool_result 相邻性');
}

console.log('流包装器健壮性 TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL STREAM-SAFETY CHECKS PASSED');
