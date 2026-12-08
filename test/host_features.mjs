// Host feature tests for the "completeness pass": per-session metering,
// audit persistence to JSONL, reset-all batch, revoke-all consent batch,
// and the audit-export download endpoint.
import { pathToFileURL } from 'node:url';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { join } from 'node:path';

const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

// isolate audit writes to a temp profile dir
const tmp = fs.mkdtempSync(join(os.tmpdir(), 'mbfga-ft-'));
process.env.DSH_PROFILE_DIR = tmp;

const ok = [], fail = [];
let section = null;
let tool = null;
let handler = null;
const ctx = {
  systemPrompt: { section(s) { if (s && s.name === 'mbfga:gear') section = s; return () => {}; } },
  tools: { register(t) { tool = t; return () => {}; } },
  webServer: { register(o) { handler = o.handler; return () => {}; } },
  effect(fn) { return fn(); },
};
mod.apply(ctx, {});

async function call(method, action, body, query) {
  const u = '/mbfga/api/' + action + (query ? '?' + query : '');
  const req = {
    url: u, method,
    [Symbol.asyncIterator]() {
      const chunks = body ? [Buffer.from(JSON.stringify(body))] : [];
      let i = 0;
      return { next: () => Promise.resolve(i < chunks.length ? { value: chunks[i++], done: false } : { value: undefined, done: true }) };
    },
  };
  const res = {
    _status: 0, _headers: {}, _body: '',
    writeHead(s, h) { this._status = s; this._headers = h || {}; },
    end(s) { this._body = s; },
  };
  await handler(req, res);
  let payload = null;
  try { payload = res._body ? JSON.parse(res._body) : null; } catch (e) { payload = res._body; }
  return { status: res._status, headers: res._headers, payload };
}

function resolveSection(sid) {
  return section.text({ agent: { session: { header: { id: sid } } } });
}

// 1) metering accumulates on assemblies
resolveSection('sess-meter-A');
resolveSection('sess-meter-A');
resolveSection('sess-meter-B');
const m = await call('GET', 'meter');
if (m.status === 200 && m.payload && m.payload.summary) {
  const a = m.payload.summary['sess-meter-A'];
  const b = m.payload.summary['sess-meter-B'];
  if (a && a.assemblies === 2 && a.injectedChars > 0 && a.estTokens > 0) ok.push('meter counts 2 assemblies for sess-meter-A');
  else fail.push('meter A: ' + JSON.stringify(a));
  if (b && b.assemblies === 1) ok.push('meter counts 1 assembly for sess-meter-B');
  else fail.push('meter B: ' + JSON.stringify(b));
} else fail.push('meter endpoint failed: ' + JSON.stringify({ status: m.status, payload: m.payload }));

// 2) reset-all clears per-session overrides
await call('POST', 'set', { session: 'sess-meter-A', gear: 'conservative' });
await call('POST', 'reset-all');
const cur = await call('GET', 'current', null, 'session=sess-meter-A');
if (cur.payload && cur.payload.gear === 'moderate') ok.push('reset-all reverts override to default');
else fail.push('reset-all not effective: ' + JSON.stringify(cur.payload));

// 3) revoke-all clears consent; high gear then blocked
const SIDR = 'sess-revoke-1';
const g = await call('GET', 'high-gate', null, 'session=' + SIDR);
await call('POST', 'activate-high', { session: SIDR, gear: 'insane', noticeVersion: mod.CONSENT_NOTICE_VERSION, challenge: g.payload.challenge, confirmWord: mod.CONSENT_CONFIRM_WORD, unlimited: true, disclaimerAccepted: true });
let st = await call('GET', 'state', null, 'session=' + SIDR);
if (st.payload && st.payload.humanConsented === true) ok.push('consent granted before revoke-all');
else fail.push('consent not granted: ' + JSON.stringify(st.payload));
await call('POST', 'revoke-all');
st = await call('GET', 'state', null, 'session=' + SIDR);
if (st.payload && st.payload.humanConsented === false) ok.push('revoke-all clears consent');
else fail.push('revoke-all ineffective: ' + JSON.stringify(st.payload));

// 4) audit persisted to JSONL in the temp profile dir
await call('POST', 'set', { session: 'sess-meter-B', gear: 'slightly-aggressive' });
const auditFile = join(tmp, 'mbfga-audit.jsonl');
if (fs.existsSync(auditFile) && fs.readFileSync(auditFile, 'utf8').trim().length > 0) {
  const lines = fs.readFileSync(auditFile, 'utf8').trim().split('\n');
  ok.push('audit persisted to JSONL (' + lines.length + ' line(s))');
  const hasSet = lines.some((l) => { try { return JSON.parse(l).event === 'set-high'; } catch (e) { return false; } });
  if (hasSet) ok.push('audit JSONL contains a set-high record');
  else fail.push('no set-high in audit JSONL');
} else fail.push('audit JSONL not written to ' + auditFile);

// 5) audit-export downloads the JSONL content
const exp = await call('GET', 'audit-export');
if (exp.status === 200 && exp.headers && /jsonl/.test((exp.headers['content-disposition'] || ''))) ok.push('audit-export streams text/jsonl attachment');
else fail.push('audit-export: ' + JSON.stringify({ status: exp.status, headers: exp.headers }));

// 6) high gears still not available in agent tool (schema/non-regression)
const highExec = await tool.execute({ gear: 'insane' }, { agent: { session: { header: { id: 'sess-x' } } } });
if (highExec && highExec.ok === false) ok.push('tool still blocks high gear after feature pass');
else fail.push('tool leaked high gear: ' + JSON.stringify(highExec));

console.log('HOST FEATURES (COMPLETENESS PASS) TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL HOST FEATURES CHECKED');

// cleanup
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}