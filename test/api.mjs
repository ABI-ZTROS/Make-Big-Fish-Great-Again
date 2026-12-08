// Exercise the /mbfga webServer handler end to end (fake req/res, but real handler logic)
// to verify the 3-way switch reads/writes one state source: set -> current -> reset.
import { pathToFileURL } from 'node:url';
const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
let handler = null;
const registrations = { servers: [], effects: [], section: null };
const ctx = {
  systemPrompt: { section (s) { if (s && s.name === 'mbfga:gear') registrations.section = s; } },
  tools: { register () {} },
  webServer: { register (o) { registrations.servers.push(o); return () => {}; } },
  effect (fn) { registrations.effects.push(fn); return fn; },
};
mod.apply(ctx, { defaultGear: 'moderate' });
for (const eff of registrations.effects) eff();
handler = registrations.servers[0].handler;

function makeReq(method, url, body) {
  return {
    method,
    url,
    [Symbol.asyncIterator]() {
      const chunks = body !== undefined ? [Buffer.from(JSON.stringify(body))] : [];
      let i = 0;
      return { next: async () => (i < chunks.length ? { value: chunks[i++], done: false } : { done: true }) };
    },
  };
}
function makeRes() {
  const r = { status: 0, body: '', ended: false };
  r.writeHead = (s, h) => { r.status = s; r.headers = h; };
  r.end = (b) => { r.body = b; r.ended = true; };
  r.json = () => r.ended ? JSON.parse(r.body) : null;
  return r;
}
async function call(method, url, body) {
  const res = makeRes();
  await handler(makeReq(method, url, body), res);
  return { status: res.status, json: res.json() };
}

// /gears
const gears = await call('GET', '/mbfga/api/gears');
if (gears.status === 200 && gears.json.ok && gears.json.gears.length === 7 && gears.json.defaultGear === 'moderate')
  ok.push('GET /gears: 7 gears (6 intensity + auto) + default');
else fail.push('GET /gears: ' + JSON.stringify(gears.json));

// /current for a fresh session -> default moderate
const cur0 = await call('GET', '/mbfga/api/current?session=sess-7');
if (cur0.json && cur0.json.gear === 'moderate') ok.push('GET /current fresh session = moderate (default)');
else fail.push('GET /current fresh: ' + JSON.stringify(cur0.json));

// /set to quite-aggressive
const set1 = await call('POST', '/mbfga/api/set', { session: 'sess-7', gear: 'quite-aggressive' });
if (set1.json && set1.json.ok && set1.json.gear === 'quite-aggressive') ok.push('POST /set -> quite-aggressive');
else fail.push('POST /set: ' + JSON.stringify(set1.json));

// /current again -> quite-aggressive (same session)
const cur1 = await call('GET', '/mbfga/api/current?session=sess-7');
if (cur1.json && cur1.json.gear === 'quite-aggressive')
  ok.push('GET /current after set = quite-aggressive (same session)');
else fail.push('GET /current after set: ' + JSON.stringify(cur1.json));

// a different session is unaffected
const cur2 = await call('GET', '/mbfga/api/current?session=sess-8');
if (cur2.json && cur2.json.gear === 'moderate') ok.push('other session still moderate (per-session isolation)');
else fail.push('other session isolation: ' + JSON.stringify(cur2.json));

// invalid gear rejected
const bad = await call('POST', '/mbfga/api/set', { session: 'sess-7', gear: 'nope' });
if (bad.status === 400) ok.push('POST /set invalid gear -> 400');
else fail.push('invalid gear status: ' + bad.status + ' ' + JSON.stringify(bad.json));

// /reset back to default
const r = await call('POST', '/mbfga/api/reset', { session: 'sess-7' });
if (r.json && r.json.ok === true && r.json.gear === 'moderate')
  ok.push('POST /reset reverts session to default');
else fail.push('POST /reset: ' + JSON.stringify(r.json));

// unknown endpoint -> 404
const unk = await call('GET', '/mbfga/api/bogus');
if (unk.status === 404) ok.push('unknown endpoint -> 404');
else fail.push('unknown endpoint status ' + unk.status);

// /prompt: before any assembly, injected is null but endpoint responds
const p0 = await call('GET', '/mbfga/api/prompt?session=sess-9');
if (p0.status === 200 && p0.json.gear === 'moderate' && p0.json.injected === null)
  ok.push('GET /prompt: responds 200, gear=moderate, injected=null before assembly');
else fail.push('GET /prompt before assembly: ' + JSON.stringify(p0.json));

// simulate an actual prompt assembly: invoke the registered section.text(context)
const asmCtx = { agent: { session: { header: { id: 'sess-9' } } } };
const gotSection = registrations.section.text(asmCtx);
if (typeof gotSection === 'string' && gotSection.indexOf('[MBFGA') === 0 && gotSection.indexOf('NORMAL') >= 0)
  ok.push('section.text(context) returns the injected section string for the session gear');
else fail.push('section.text returned unexpected: ' + JSON.stringify(gotSection));

// now /prompt should return the snapshot captured during assembly
const p1 = await call('GET', '/mbfga/api/prompt?session=sess-9');
const inj = p1.json && p1.json.injected;
if (p1.json && p1.json.source === 'assembly-snapshot' && inj && inj.text === gotSection && inj.gear === 'moderate')
  ok.push('GET /prompt after assembly: returns the snapshotted injected section text');
else fail.push('GET /prompt after assembly: ' + JSON.stringify(p1.json));

// per-session isolation of injection snapshot: another session stays null
const p2 = await call('GET', '/mbfga/api/prompt?session=sess-other');
if (p2.json && p2.json.injected === null) ok.push('GET /prompt isolation: other session no snapshot');
else fail.push('GET /prompt isolation: ' + JSON.stringify(p2.json));

// no-session fallback: returns the most recent assembly snapshot (any session)
const pl = await call('GET', '/mbfga/api/prompt');
if (pl.json && pl.json.injected && pl.json.injected.text === gotSection)
  ok.push('GET /prompt (no session): returns the latest assembly snapshot');
else fail.push('GET /prompt (no session): ' + JSON.stringify(pl.json));

// /health: reports host self-check state (section registered via earlier section.text call)
const h = await call('GET', '/mbfga/api/health');
const hj = h.json || {};
if (h.status === 200 && hj.service === 'mbfga' && hj.toolRegistered === true &&
    hj.serverRegistered === true && typeof hj.assemblyCount === 'number' &&
    hj.uptimeMs >= 0 && hj.defaultGear === 'moderate' && hj.sectionRegistered === true)
  ok.push('GET /health: reports tool+server+section registered and assemblyCount');
else fail.push('GET /health: ' + JSON.stringify(hj));

console.log('HTTP API TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL API CHECKS PASSED');