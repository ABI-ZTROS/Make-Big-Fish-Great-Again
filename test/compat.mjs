// 跨版本兼容测试：当 DSH 构建缺少可选服务（sessionProjections / llm）时，
// MBFGA 必须仍能完整加载（齿轮/工具/UI/协议 section 全在），只是对应能力降级。
// 这条测试守护一个真实回归：曾经把 `if (!probeOptional("llm")) return;` 写在
// apply() 顶层，导致 return 终止整个 apply —— 工具和 UI 全部消失。
import { pathToFileURL } from 'node:url';

const w = 'D:/Documents/deepseek-harness/default-workspace/Make Big Fish Geaat Again';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];

function boot(available) {
  const reg = { sections: [], tools: [], servers: [], events: [] };
  const ctx = {
    systemPrompt: { section(s) { reg.sections.push(s); return () => {}; } },
    tools: { register(t) { reg.tools.push(t); return () => {}; } },
    webServer: { register(o) { reg.servers.push(o); return () => {}; } },
    effect(fn) { return fn(); },
    on(n) { reg.events.push(n); return () => {}; },
    get(name) { return available.includes(name) ? { stub: name } : undefined; },
  };
  mod.apply(ctx, {});
  return reg;
}

// ---- 1) 最差环境：两个可选服务都没有
{
  const reg = boot([]);
  if (reg.sections.length === 3) ok.push('无可选服务时：3 个系统提示 section 仍注册');
  else fail.push('无可选服务时 section 数 = ' + reg.sections.length);
  if (reg.tools.length === 1 && reg.tools[0].name === 'mbfga_set_gear')
    ok.push('无可选服务时：齿轮工具仍注册');
  else fail.push('无可选服务时工具丢失');
  if (reg.servers.length === 1 && reg.servers[0].path === '/mbfga')
    ok.push('无可选服务时：Web UI 路由仍注册');
  else fail.push('无可选服务时 UI 路由丢失');
  if (!reg.events.includes('llm/stream')) ok.push('无 llm 服务时：不订阅 llm/stream（优雅降级）');
  else fail.push('无 llm 服务时仍订阅了 llm/stream');
}

// ---- 2) 完整环境：两个可选服务都在
{
  const reg = boot(['sessionProjections', 'llm']);
  if (reg.sections.length === 3 && reg.tools.length === 1 && reg.servers.length === 1)
    ok.push('完整环境：section/tool/server 全部注册');
  else fail.push('完整环境注册不全: ' + JSON.stringify({ s: reg.sections.length, t: reg.tools.length, v: reg.servers.length }));
  if (reg.events.includes('llm/stream')) ok.push('有 llm 服务时：订阅 llm/stream');
  else fail.push('有 llm 服务时未订阅');
}

// ---- 3) /health 如实报告可选服务可用性
{
  const reg = boot([]);
  const handler = reg.servers[0].handler;
  const req = { url: '/mbfga/api/health', method: 'GET', [Symbol.asyncIterator]() { return { next: async () => ({ done: true }) }; } };
  const res = { _b: '', writeHead() {}, end(b) { this._b = b; } };
  await handler(req, res);
  const p = JSON.parse(res._b);
  if (p.optionalServices && p.optionalServices.sessionProjections === false && p.optionalServices.llm === false)
    ok.push('/health 如实报告可选服务缺失');
  else fail.push('/health optionalServices 错: ' + JSON.stringify(p.optionalServices));
  if (p.gearDistribution && p.defaultGear === 'moderate')
    ok.push('/health 在降级环境仍返回完整状态');
  else fail.push('/health 降级环境返回不完整');
}

// ---- 4) inject 只强依赖核心三项
if (Array.isArray(mod.inject) && mod.inject.length === 3
    && mod.inject.includes('tools') && mod.inject.includes('webServer') && mod.inject.includes('systemPrompt'))
  ok.push('inject 仅强依赖 tools/webServer/systemPrompt');
else fail.push('inject 声明不符: ' + JSON.stringify(mod.inject));
if (Array.isArray(mod.OPTIONAL_SERVICES) && mod.OPTIONAL_SERVICES.includes('sessionProjections') && mod.OPTIONAL_SERVICES.includes('llm'))
  ok.push('OPTIONAL_SERVICES 正确标注 sessionProjections/llm');
else fail.push('OPTIONAL_SERVICES 缺失');

console.log('MBFGA 跨版本兼容 TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL COMPAT CHECKS PASSED');