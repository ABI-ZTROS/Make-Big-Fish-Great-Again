// Completeness-pass test: config validation, gear distribution, brakes toggles,
// override inspect/revert, dry-run preview, locale endpoint, and autoChosen cleanup.
import { pathToFileURL } from 'node:url';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { join } from 'node:path';

const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const tmp = fs.mkdtempSync(join(os.tmpdir(), 'mbfga-full-'));
process.env.DSH_PROFILE_DIR = tmp;

const ok = [], fail = [];

// ---- 1) config validation: bad defaultGear must be reported, not silently swapped
{
  const mod = await import(pathToFileURL(w + '/lib/index.js').href + '?v=cfg');
  let handler = null;
  const ctx = {
    systemPrompt: { section() { return () => {}; } },
    tools: { register() { return () => {}; } },
    webServer: { register(o) { handler = o.handler; return () => {}; } },
    effect(fn) { return fn(); },
  };
  mod.apply(ctx, { defaultGear: 'not-a-gear' });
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

  const h = await call('/mbfga/api/health');
  if (h.payload && h.payload.configIssue && h.payload.configIssue.given === 'not-a-gear')
    ok.push('invalid defaultGear reported in /health configIssue');
  else fail.push('configIssue missing: ' + JSON.stringify(h.payload && h.payload.configIssue));
  if (h.payload && h.payload.configIssue && h.payload.configIssue.used === 'moderate')
    ok.push('invalid defaultGear fell back to moderate');
  else fail.push('fallback not reported');

  // ---- 2) gear distribution shape
  const d = h.payload && h.payload.gearDistribution;
  if (d && d.byGear && typeof d.total === 'number' && typeof d.highRisk === 'number' && typeof d.auto === 'number')
    ok.push('gearDistribution present (total/highRisk/auto)');
  else fail.push('gearDistribution malformed: ' + JSON.stringify(d));

  // ---- 3) brakes: default on, toggle off/on
  if (h.payload && h.payload.brakes && h.payload.brakes.reanchor === true && h.payload.brakes.privilegeWall === true && h.payload.brakes.readOnce === true)
    ok.push('brakes default to enabled');
  else fail.push('brakes default wrong: ' + JSON.stringify(h.payload && h.payload.brakes));

  let b = await call('/mbfga/api/brakes', 'POST', { reanchor: false, readOnce: false });
  if (b.payload && b.payload.brakes.reanchor === false && b.payload.brakes.readOnce === false && b.payload.brakes.privilegeWall === true)
    ok.push('brakes toggle independently (reanchor/readOnce off, privilegeWall kept)');
  else fail.push('brakes toggle failed: ' + JSON.stringify(b.payload));

  b = await call('/mbfga/api/brakes');
  if (b.payload && b.payload.brakes && b.payload.brakes.reanchor === false) ok.push('GET /brakes reports current state');
  else fail.push('GET /brakes failed');

  // ---- 4) override inspect + revert
  await call('/mbfga/api/override', 'POST', { gear: 'moderate', text: 'CUSTOM BODY' });
  let ov = await call('/mbfga/api/override?gear=moderate');
  if (ov.payload && ov.payload.item && ov.payload.item.overridden === true && ov.payload.item.current === 'CUSTOM BODY')
    ok.push('GET /override shows the active override + builtin');
  else fail.push('override inspect failed: ' + JSON.stringify(ov.payload));
  if (ov.payload && ov.payload.item.builtin && ov.payload.item.builtin.length > 50)
    ok.push('override inspect returns the built-in body for diffing');
  else fail.push('builtin body missing');

  let rv = await call('/mbfga/api/override-revert', 'POST', { gear: 'moderate' });
  if (rv.payload && rv.payload.ok && rv.payload.reverted === 1 && rv.payload.remaining === 0)
    ok.push('override-revert restores the built-in body');
  else fail.push('override-revert failed: ' + JSON.stringify(rv.payload));
  ov = await call('/mbfga/api/override?gear=moderate');
  if (ov.payload && ov.payload.item.overridden === false) ok.push('override cleared after revert');
  else fail.push('override still set after revert');

  // ---- 5) dry-run preview
  const pv = await call('/mbfga/api/preview?gear=insane');
  if (pv.payload && pv.payload.ok && pv.payload.text.includes('[MBFGA') && pv.payload.chars === pv.payload.text.length)
    ok.push('dry-run preview renders a full prompt (' + pv.payload.chars + ' chars)');
  else fail.push('preview failed: ' + JSON.stringify(pv.payload && pv.payload.chars));
  if (pv.payload && pv.payload.brakes) ok.push('preview reports current brake state');
  else fail.push('preview missing brakes');

  // ---- 6) locale endpoint
  const lz = await call('/mbfga/api/locale?lang=zh');
  const le = await call('/mbfga/api/locale?lang=en');
  if (lz.payload && lz.payload.strings && Object.keys(lz.payload.strings).length > 10)
    ok.push('locale zh returns UI strings (' + Object.keys(lz.payload.strings).length + ')');
  else fail.push('locale zh empty');
  if (le.payload && le.payload.strings && le.payload.strings.gearControl && le.payload.strings.gearControl !== lz.payload.strings.gearControl)
    ok.push('locale en differs from zh (real translation)');
  else fail.push('locale en not translated');

  // ---- 7) autoChosen cleanup on reset / gear switch
  await call('/mbfga/api/set', 'POST', { session: 'S-A', gear: 'auto' });
  let cur = await call('/mbfga/api/current?session=S-A');
  if (cur.payload && cur.payload.gear === 'auto') ok.push('session set to auto');
  else fail.push('set auto failed');
  // simulate the agent reporting a pick through the tool is covered in auto_gear.mjs;
  // here verify that switching gear away clears auto bookkeeping.
  await call('/mbfga/api/set', 'POST', { session: 'S-A', gear: 'moderate' });
  cur = await call('/mbfga/api/current?session=S-A');
  if (cur.payload && cur.payload.gear === 'moderate' && cur.payload.autoChosen === null)
    ok.push('switching out of auto clears autoChosen');
  else fail.push('autoChosen not cleared: ' + JSON.stringify(cur.payload));

  // ---- 8) reset-all clears auto bookkeeping and reports the real cleared count
  await call('/mbfga/api/set', 'POST', { session: 'S-B', gear: 'auto' });
  const ra = await call('/mbfga/api/reset-all', 'POST', {});
  if (ra.payload && ra.payload.ok && ra.payload.cleared >= 1)
    ok.push('reset-all reports the real cleared count (' + ra.payload.cleared + ')');
  else fail.push('reset-all count wrong: ' + JSON.stringify(ra.payload));
  cur = await call('/mbfga/api/current?session=S-B');
  if (cur.payload && cur.payload.gear === 'moderate' && cur.payload.autoChosen === null)
    ok.push('reset-all clears auto session back to default');
  else fail.push('reset-all left auto state: ' + JSON.stringify(cur.payload));
}

// ---- 9) /gears advertises the risk model (no client-side hardcoding)
{
  const mod2 = await import(pathToFileURL(w + '/lib/index.js').href + '?v=gears');
  let handler = null;
  const ctx = {
    systemPrompt: { section() { return () => {}; } },
    tools: { register() { return () => {}; } },
    webServer: { register(o) { handler = o.handler; return () => {}; } },
    effect(fn) { return fn(); },
  };
  mod2.apply(ctx, {});
  const req = { url: '/mbfga/api/gears', method: 'GET', [Symbol.asyncIterator]() { return { next: async () => ({ done: true }) }; } };
  const res = { _b: '', writeHead() {}, end(b) { this._b = b; } };
  await handler(req, res);
  const p = JSON.parse(res._b);
  if (Array.isArray(p.highGears) && p.highGears.length === 2 && p.highGears.includes('insane'))
    ok.push('/gears exposes highGears (single source of truth)');
  else fail.push('/gears highGears missing: ' + JSON.stringify(p.highGears));
  if (p.autoGear === 'auto') ok.push('/gears exposes autoGear id');
  else fail.push('/gears autoGear missing');
}

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}

console.log('MBFGA COMPLETENESS TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL COMPLETENESS CHECKS PASSED');