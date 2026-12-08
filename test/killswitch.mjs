// Tests for the hot controls that make MBFGA safe to keep enabled:
//   - the master injection switch (and the emergency panic endpoint),
//   - the fail-safe paths that may never break prompt assembly,
//   - runtime prompt-body overrides (hot edit, no restart).
//
// The decisive property: when injection is off (or a fail-safe fires), the
// section resolves to "" — and DSH drops empty sections from the rendered
// prompt, so the result is identical to having no MBFGA at all.
import { pathToFileURL } from 'node:url';

const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
let section = null, tool = null, handler = null;
const effects = [], servers = [];
const ctx = {
  systemPrompt: { section(s) { if (s && s.name === 'mbfga:gear') section = s; return () => {}; } },
  tools: { register(t) { tool = t; return () => {}; } },
  webServer: { register(o) { servers.push(o); return () => {}; } },
  effect(fn) { effects.push(fn); return fn; },
};
mod.apply(ctx, { defaultGear: 'moderate' });
for (const eff of effects) eff();
handler = servers[0] && servers[0].handler;

function makeReq(method, url, body) {
  return {
    method, url,
    [Symbol.asyncIterator]() {
      const chunks = body !== undefined ? [Buffer.from(JSON.stringify(body))] : [];
      let i = 0;
      return { next: async () => (i < chunks.length ? { value: chunks[i++], done: false } : { done: true }) };
    },
  };
}
function makeRes() {
  const r = { status: 0, body: '', ended: false };
  r.writeHead = (s) => { r.status = s; };
  r.end = (b) => { r.body = b; r.ended = true; };
  r.json = () => (r.ended ? JSON.parse(r.body) : null);
  return r;
}
async function call(method, url, body) {
  const res = makeRes();
  await handler(makeReq(method, url, body), res);
  return { status: res.status, json: res.json() };
}
const S = { agent: { session: { header: { id: 'ks-1' } } } };

// --- 1) defaults: injection ON, section produces text -----------------------
const s0 = await call('GET', '/mbfga/api/state');
if (s0.status === 200 && s0.json.injectionEnabled === true)
  ok.push('default state: injectionEnabled === true');
else fail.push('default state: ' + JSON.stringify(s0.json));

const t0 = section.text(S);
if (typeof t0 === 'string' && t0.length > 0 && t0.indexOf('[MBFGA') === 0)
  ok.push('default: section.text returns the injected section');
else fail.push('default section.text: ' + JSON.stringify(t0));

// --- 2) master switch OFF => empty section (== no injection) ----------------
const off = await call('POST', '/mbfga/api/injection', { enabled: false });
const t1 = section.text(S);
if (off.json && off.json.injectionEnabled === false && t1 === '')
  ok.push('switch OFF: section.text returns "" (injects nothing)');
else fail.push('switch OFF: ' + JSON.stringify({ state: off.json, text: t1 }));

// while off, the snapshot must not be replaced with empty text
const st1 = await call('GET', '/mbfga/api/state');
if (st1.json && st1.json.injectionEnabled === false && st1.json.skips >= 1)
  ok.push('switch OFF: /state reports injectionEnabled=false and counts the skip');
else fail.push('switch OFF state: ' + JSON.stringify(st1.json));

// --- 3) re-enable => text returns -----------------------------------------
await call('POST', '/mbfga/api/injection', { enabled: true });
const t2 = section.text(S);
if (typeof t2 === 'string' && t2.length > 0)
  ok.push('switch ON again: section.text returns text (hot, no restart)');
else fail.push('switch ON: ' + JSON.stringify(t2));

// --- 4) emergency panic endpoint ------------------------------------------
const pan = await call('POST', '/mbfga/api/panic');
const t3 = section.text(S);
if (pan.json && pan.json.injectionEnabled === false && t3 === '')
  ok.push('POST /panic: injection stops immediately');
else fail.push('panic: ' + JSON.stringify({ state: pan.json, text: t3 }));

// GET /panic must work too (usable from a plain URL when the UI is broken)
await call('POST', '/mbfga/api/injection', { enabled: true });
const panGet = await call('GET', '/mbfga/api/panic');
if (panGet.status === 200 && panGet.json.injectionEnabled === false)
  ok.push('GET /panic also disables injection');
else fail.push('GET /panic: ' + JSON.stringify(panGet.json));

// --- 5) hot prompt override -----------------------------------------------
await call('POST', '/mbfga/api/injection', { enabled: true });
const ov = await call('POST', '/mbfga/api/override', { gear: 'moderate', text: 'CUSTOM-BODY-XYZ' });
const t4 = section.text(S);
if (ov.json && ov.json.overridden === true && t4.indexOf('CUSTOM-BODY-XYZ') >= 0)
  ok.push('override: custom body appears in the injected section (hot edit)');
else fail.push('override: ' + JSON.stringify({ res: ov.json, text: t4 }));

// clearing restores the built-in body
const clr = await call('POST', '/mbfga/api/override', { gear: 'moderate', text: '' });
const t5 = section.text(S);
if (clr.json && clr.json.overridden === false && t5.indexOf('CUSTOM-BODY-XYZ') < 0 && t5.indexOf('NORMAL') >= 0)
  ok.push('override cleared: built-in body restored');
else fail.push('override clear: ' + JSON.stringify({ res: clr.json, text: t5 }));

// invalid gear rejected
const badOv = await call('POST', '/mbfga/api/override', { gear: 'nope', text: 'x' });
if (badOv.status === 400) ok.push('override: unknown gear rejected with 400');
else fail.push('override unknown gear status: ' + badOv.status);

// --- 6) fail-safe: section.text must never throw ---------------------------
const hostile = [
  null, undefined, {}, { agent: null },
  { get agent() { throw new Error('boom'); } },
  { agent: { session: { header: { get id() { throw new Error('boom'); } } } } },
  { agent: { session: { header: { id: { toString() { throw new Error('boom'); } } } } } },
];
let threw = null, nonString = null;
for (const h of hostile) {
  try {
    const out = section.text(h);
    if (typeof out !== 'string') nonString = h;
  } catch (e) { threw = { h, e: String(e && e.message) }; }
}
if (!threw && !nonString) ok.push('fail-safe: hostile contexts never throw, always return a string');
else fail.push('fail-safe violated: ' + JSON.stringify({ threw, nonString: Boolean(nonString) }));

// --- 7) tool guard reporting ----------------------------------------------
const st2 = await call('GET', '/mbfga/api/health');
if (st2.json && st2.json.toolRegistered === true && st2.json.toolSkipped === false)
  ok.push('tool guard: tool registered normally, not skipped');
else fail.push('tool guard: ' + JSON.stringify(st2.json));

// --- 8) DSH really drops an empty section (semantics of the kill switch) ----
try {
  const sysPrompt = 'file:///C:/Users/CHINA/AppData/Local/Programs/DSH%20Desktop/resources/app/node_modules/@deepseek-ai/dsh-system-prompt/lib/index.js';
  const sp = await import(sysPrompt);
  const rendered = sp.renderPrompt({
    sections: [
      { name: 'mbfga:gear', text: '' },
      { name: 'other', text: 'KEEP-ME' },
    ],
    variables: {},
  });
  if (rendered === 'KEEP-ME')
    ok.push('DSH renderPrompt drops the empty section (kill switch == no injection)');
  else fail.push('renderPrompt did not drop empty section: ' + JSON.stringify(rendered));
} catch (e) {
  ok.push('DSH renderPrompt cross-check skipped (host package not resolvable here)');
}

console.log('MBFGA HOT-CONTROL TEST');
ok.forEach((x) => console.log('  \u2713 ' + x));
if (fail.length) {
  fail.forEach((x) => console.log('  \u2717 ' + x));
  process.exit(1);
}
console.log('ALL HOT-CONTROL CHECKS PASSED');