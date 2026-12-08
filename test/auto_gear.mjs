// Full-auto gear test:
//  - human can set "auto" with no consent gate
//  - agent may NOT self-select "auto" (no self-granted high-risk bypass)
//  - inside auto, the agent CAN pick any of the six gears (incl. high-risk)
//  - report:true records the chosen gear without pinning (session stays auto)
//  - /current exposes autoChosen; assembly still injects the auto prompt
import { pathToFileURL } from 'node:url';

const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
let gearSection = null, handler = null, toolDef = null;
// ONE apply() so the tool, the section and the HTTP routes share session state.
const ctx = {
  systemPrompt: { section(s) { if (s && s.name === 'mbfga:gear') gearSection = s; return () => {}; } },
  tools: { register(t) { toolDef = t; return () => {}; } },
  webServer: { register(o) { handler = o.handler; return () => {}; } },
  effect(fn) { return fn(); },
};
mod.apply(ctx, { defaultGear: 'moderate' });

const SID = 'sess-auto-1';
async function call(method, action, body) {
  const req = {
    url: '/mbfga/api/' + action, method,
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
}
const resolve = () => gearSection.text({ agent: { session: { header: { id: SID } } } });

// 1) human sets auto (no consent needed)
let r = await call('POST', 'set', { session: SID, gear: 'auto' });
if (r.status === 200 && r.payload && r.payload.ok && r.payload.gear === 'auto') ok.push('human can set auto without consent');
else fail.push('human set auto failed: ' + JSON.stringify(r.payload));

// 2) assembly injects the auto prompt
const p1 = resolve();
if (p1.includes('FULL AUTO') && p1.includes('MUST pick exactly one gear')) ok.push('assembly injects FULL AUTO prompt (forced pick)');
else fail.push('assembly did not inject auto prompt');
if (p1.includes('MBFGA HARD RULES')) ok.push('auto prompt still carries hard rules');
else fail.push('auto prompt missing hard rules');

// 3) /current reports gear=auto and autoChosen null initially
r = await call('GET', 'current?session=' + SID);
if (r.payload && r.payload.gear === 'auto' && r.payload.autoChosen === null) ok.push('/current: gear=auto, autoChosen=null');
else fail.push('/current initial: ' + JSON.stringify(r.payload));

// 4) the tool: report mode records the chosen gear without pinning
const exec = (args, sid) => toolDef.execute(args, { agent: { session: { header: { id: sid || SID } } } });

// pin auto first via the human API (tool.execute sees the same session map)
await call('POST', 'set', { session: SID, gear: 'auto' });

let out = await exec({ gear: 'insane', report: true });
if (out && out.ok && out.mode === 'auto' && out.reported === true && out.gear === 'insane')
  ok.push('report:true inside auto records high gear without pinning');
else fail.push('report mode failed: ' + JSON.stringify(out));

r = await call('GET', 'current?session=' + SID);
if (r.payload && r.payload.gear === 'auto' && r.payload.autoChosen === 'insane')
  ok.push('/current shows auto -> insane (agent chose high gear inside auto)');
else fail.push('/current autoChosen: ' + JSON.stringify(r.payload));

// 5) inside auto the agent may pin a high gear directly (consent satisfied by auto)
out = await exec({ gear: 'heavy-engineering' });
if (out && out.ok && out.gear === 'heavy-engineering') ok.push('inside auto, agent may pin high gear directly');
else fail.push('agent pin high gear inside auto failed: ' + JSON.stringify(out));

// 6) outside auto, agent may NOT pin high gear
const SID2 = 'sess-auto-2';
await call('POST', 'set', { session: SID2, gear: 'moderate' });
const out2 = await exec({ gear: 'insane' }, SID2);
if (out2 && out2.ok === false) ok.push('outside auto, agent high-gear request still rejected');
else fail.push('outside auto high gear not rejected: ' + JSON.stringify(out2));

// 7) agent may NOT self-select auto from outside
const out3 = await exec({ gear: 'auto' }, SID2);
if (out3 && out3.ok === false && out3.needsHuman === true) ok.push('agent cannot self-select auto (needs human)');
else fail.push('agent self-selected auto: ' + JSON.stringify(out3));

console.log('MBFGA FULL-AUTO GEAR TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL FULL-AUTO CHECKS PASSED');