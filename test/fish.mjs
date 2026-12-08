// 战绩系统测试：真实命中计数 + 烂梗等级 + 滚木/中奖状态 + /fish 端点 + 页脚彩蛋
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
  // advertise the optional services this fake provides
  get(name) { return name === "llm" || name === "sessionProjections" ? { stub: name } : undefined; },
  on(n, f) {
    if (n === 'llm/stream') llmHook = f;
    if (n === 'session/event') eventHandler = f;
    return () => {};
  },
};
mod.apply(ctx, { defaultGear: 'moderate' });

const SID = 'sess-fish';
const call = async (u, m, body) => {
  const req = {
    url: u, method: m || 'GET',
    [Symbol.asyncIterator]() {
      const chunks = body ? [Buffer.from(JSON.stringify(body))] : [];
      let i = 0;
      return { next: async () => (i < chunks.length ? { value: chunks[i++], done: false } : { done: true }) };
    },
  };
  const res = { _s: 0, _b: '', writeHead(s) { this._s = s; }, end(b) { this._b = b; } };
  await handler(req, res);
  let p = null; try { p = JSON.parse(res._b); } catch {}
  return { status: res._s, payload: p };
};

// ---- 1) 初始状态：滚木（空气）
let f = await call('/mbfga/api/fish');
if (f.payload && f.payload.total === 0 && f.payload.rank === '滚木' && f.payload.status.includes('滚木'))
  ok.push('初始战绩 = 滚木（空气，未命中）');
else fail.push('初始状态错: ' + JSON.stringify(f.payload));

// ---- 2) 触发一次伪调用 -> noFakeCall 命中
const mk = (cs) => (async function* () { for (const c of cs) yield c; })();
const out = [];
for await (const c of llmHook({ sessionId: SID, tools: [] }, () => mk([
  { type: 'text-delta', index: 0, text: 'I will call <invoke name="x">' },
  { type: 'finish' },
]))) out.push(c);
// 需要一次装配来消费 pending，从而注入并计数
gearSection.text({ agent: { session: { header: { id: SID } } } });

f = await call('/mbfga/api/fish');
if (f.payload && f.payload.hits.noFakeCall >= 1 && f.payload.total >= 1)
  ok.push('伪调用命中已计入战绩（noFakeCall=' + f.payload.hits.noFakeCall + '）');
else fail.push('伪调用未计入: ' + JSON.stringify(f.payload && f.payload.hits));

if (f.payload && f.payload.rank !== '滚木' && f.payload.status === '中奖')
  ok.push('命中后状态 = 中奖，等级 = ' + f.payload.rank);
else fail.push('命中后状态错: ' + JSON.stringify({ rank: f.payload && f.payload.rank, status: f.payload && f.payload.status }));

// ---- 3) 有烂梗播报
if (f.payload && typeof f.payload.lastLine === 'string' && f.payload.lastLine.length > 0)
  ok.push('有烂梗播报：' + f.payload.lastLine);
else fail.push('缺少烂梗播报');

// ---- 4) 摸鱼指数存在
if (f.payload && f.payload.moyu && typeof f.payload.moyu.per1k === 'number')
  ok.push('摸鱼指数已统计（per1k=' + f.payload.moyu.per1k + '）');
else fail.push('摸鱼指数缺失');

// ---- 5) 等级表存在
if (f.payload && Array.isArray(f.payload.ranks) && f.payload.ranks.length >= 5)
  ok.push('等级表完整（' + f.payload.ranks.length + ' 级，含滚木）');
else fail.push('等级表缺失');

// ---- 6) 页脚带战绩彩蛋
const out2 = [];
for await (const c of llmHook({ sessionId: SID, tools: [] }, () => mk([
  { type: 'text-delta', index: 0, text: '正常回答' }, { type: 'finish' },
]))) out2.push(c);
const footer = out2.filter((c) => c.type === 'text-delta' && c.text && c.text.includes('[MBFGA]')).map((c) => c.text).join('');
if (footer.includes('战绩：')) ok.push('页脚带战绩彩蛋');
else fail.push('页脚缺战绩: ' + JSON.stringify(footer));
console.log('\n页脚样例：\n' + footer.trim() + '\n');

console.log('MBFGA 战绩系统 TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL 战绩 CHECKS PASSED');