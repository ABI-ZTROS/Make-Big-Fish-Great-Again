// Consent-gate regression tests for the high-risk feature (safety/security layer).
//
// High gears (insane, heavy-engineering) must be human-only:
//   - the agent tool rejects them outright,
//   - the web /set endpoint is a 403 without a valid consent grant,
//   - activation requires (noticeVersion + confirmWord + a host-issued challenge),
//   - once granted, /set may enter the high gear for that session,
//   - the injected prompt on a high gear carries the "deeper not broader" scope note.
import { pathToFileURL } from 'node:url';

const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
let tool = null;
let handler = null;
const ctx = {
  systemPrompt: { section() {} },
  tools: { register(t) { tool = t; return () => {}; } },
  webServer: { register(o) { handler = o.handler; return () => {}; } },
  effect(fn) { return fn(); },
};
mod.apply(ctx, { defaultGear: 'moderate' });

async function call(method, action, body, query) {
  const u = '/mbfga/api/' + action + (query ? '?' + query : '');
  const req = {
    url: u,
    method,
    [Symbol.asyncIterator]() {
      const chunks = body ? [Buffer.from(JSON.stringify(body))] : [];
      let i = 0;
      return {
        next: async () => (i < chunks.length ? { value: chunks[i++], done: false } : { value: undefined, done: true }),
      };
    },
  };
  let status = 0, payload = null;
  const res = {
    writeHead(s) { status = s; },
    end(s) { payload = JSON.parse(s); },
  };
  await handler(req, res);
  return { status, payload };
}

const SID = 'sess-consent-1';

// 1) agent tool rejects a high gear
const highExec = await tool.execute({ gear: 'insane' }, { agent: { session: { header: { id: SID } } } });
if (highExec && highExec.ok === false && /human-only/i.test(highExec.error || '')) ok.push('agent tool blocks insane without consent');
else fail.push('agent tool must reject high gear: ' + JSON.stringify(highExec));

const heExec = await tool.execute({ gear: 'heavy-engineering' }, { agent: { session: { header: { id: SID } } } });
if (heExec && heExec.ok === false) ok.push('agent tool blocks heavy-engineering without consent');
else fail.push('agent tool must reject heavy-engineering: ' + JSON.stringify(heExec));

// 2) /set with a high gear is rejected (403, needsConsent) before consent
const setBefore = await call('POST', 'set', { session: SID, gear: 'insane' });
if (setBefore.status === 403 && setBefore.payload && setBefore.payload.needsConsent === true) ok.push('/set high gear -> 403 needsConsent before consent');
else fail.push('/set before consent: ' + JSON.stringify({ status: setBefore.status, payload: setBefore.payload }));

// 3) /set with a low gear still works without consent
const setLow = await call('POST', 'set', { session: SID, gear: 'quite-aggressive' });
if (setLow.status === 200 && setLow.payload.ok === true) ok.push('/set low gear works without consent');
else fail.push('/set low: ' + JSON.stringify({ status: setLow.status, payload: setLow.payload }));

// 4) /high-gate issues a challenge bound to the session
const gate = await call('GET', 'high-gate', null, 'session=' + SID);
if (gate.status === 200 && gate.payload && typeof gate.payload.challenge === 'string'
    && gate.payload.noticeVersion === mod.CONSENT_NOTICE_VERSION
    && gate.payload.confirmWord === mod.CONSENT_CONFIRM_WORD)
  ok.push('/high-gate returns noticeVersion + confirmWord + session-bound challenge');
else fail.push('/high-gate: ' + JSON.stringify(gate.payload));
const challenge = gate.payload && gate.payload.challenge;

// 5) /activate-high with wrong word is rejected
const wrongWord = await call('POST', 'activate-high', { session: SID, gear: 'insane', noticeVersion: mod.CONSENT_NOTICE_VERSION, challenge, confirmWord: 'NOPE' });
if (wrongWord.status === 403) ok.push('/activate-high rejects a wrong confirm word');
else fail.push('wrong word accepted: ' + JSON.stringify({ status: wrongWord.status, payload: wrongWord.payload }));

// 6) /activate-high with stale/bad challenge is rejected
const badCh = await call('POST', 'activate-high', { session: SID, gear: 'insane', noticeVersion: mod.CONSENT_NOTICE_VERSION, challenge: 'bogus', confirmWord: mod.CONSENT_CONFIRM_WORD });
if (badCh.status === 403) ok.push('/activate-high rejects a bad challenge');
else fail.push('bad challenge accepted: ' + JSON.stringify({ status: badCh.status, payload: badCh.payload }));

// 7) /activate-high with wrong notice version is rejected
const badVer = await call('POST', 'activate-high', { session: SID, gear: 'insane', noticeVersion: mod.CONSENT_NOTICE_VERSION + 999, challenge, confirmWord: mod.CONSENT_CONFIRM_WORD });
if (badVer.status === 403) ok.push('/activate-high rejects a stale notice version');
else fail.push('wrong version accepted: ' + JSON.stringify({ status: badVer.status, payload: badVer.payload }));

// 8) full valid activation works (challenge + version + word) and sets the gear
const act = await call('POST', 'activate-high', { session: SID, gear: 'insane', noticeVersion: mod.CONSENT_NOTICE_VERSION, challenge, confirmWord: mod.CONSENT_CONFIRM_WORD, label: 'x' });
if (act.status === 200 && act.payload && act.payload.ok === true && act.payload.gear === 'insane')
  ok.push('/activate-high grants consent and sets insane');
else fail.push('activation failed: ' + JSON.stringify({ status: act.status, payload: act.payload }));

// 9) after consent, /set can enter a high gear
const setAfter = await call('POST', 'set', { session: SID, gear: 'heavy-engineering' });
if (setAfter.status === 200 && setAfter.payload.ok === true && setAfter.payload.gear === 'heavy-engineering')
  ok.push('/set high gear works after consent');

// 10) /high-gate now reports consented=true
const gate2 = await call('GET', 'high-gate', null, 'session=' + SID);
if (gate2.payload && gate2.payload.consented === true) ok.push('/high-gate reports consented=true after grant');
else fail.push('consented not true: ' + JSON.stringify(gate2.payload));

// 11) prompt for a high gear carries the "deeper not broader" scope note
const p = mod.promptForGear('insane', null, null);
if (p.includes('Deeper, not broader') && p.includes('reasonable category')) ok.push('high-gear prompt carries the scope note');
else fail.push('high prompt missing scope note');
const lp = mod.promptForGear('moderate', null, null);
if (!lp.includes('Deeper, not broader')) ok.push('low-gear prompt has no scope note');
else fail.push('low prompt unexpectedly has scope note');

// 12) "unlimited" without disclaimerAccepted => refused (403)
const SID2 = 'sess-consent-unlim-1';
const gateU0 = await call('GET', 'high-gate', null, 'session=' + SID2);
const chU0 = gateU0.payload && gateU0.payload.challenge;
const unlimNoDisc = await call('POST', 'activate-high', {
  session: SID2, gear: 'insane', noticeVersion: mod.CONSENT_NOTICE_VERSION, challenge: chU0, confirmWord: mod.CONSENT_CONFIRM_WORD, unlimited: true,
});
if (unlimNoDisc.status === 403 && /disclaimer/i.test(unlimNoDisc.payload.error || ''))
  ok.push('unlimited grant without disclaimerAccepted => 403 refused');
else fail.push('unlimited without disclaimer accepted: ' + JSON.stringify({ status: unlimNoDisc.status, payload: unlimNoDisc.payload }));

// 13) fresh challenge, unlimited with disclaimerAccepted => granted + unlimited reported
const gateU1 = await call('GET', 'high-gate', null, 'session=' + SID2);
const chU1 = gateU1.payload && gateU1.payload.challenge;
const j = await call('POST', 'activate-high', {
  session: SID2, gear: 'heavy-engineering', noticeVersion: mod.CONSENT_NOTICE_VERSION, challenge: chU1, confirmWord: mod.CONSENT_CONFIRM_WORD, unlimited: true, disclaimerAccepted: true,
});
if (j.status === 200 && j.payload && j.payload.ok === true && j.payload.unlimited === true && j.payload.expiresInMs === null)
  ok.push('unlimited + disclaimerAccepted => granted, expiresInMs null');
else fail.push('unlimited grant failed: ' + JSON.stringify({ status: j.status, payload: j.payload }));

// 14) /high-gate reports unlimited=true after unlimited grant
const gateU2 = await call('GET', 'high-gate', null, 'session=' + SID2);
if (gateU2.payload && gateU2.payload.unlimited === true) ok.push('/high-gate reports unlimited=true');
else fail.push('unlimited flag not reported: ' + JSON.stringify(gateU2.payload));

// 15) bounded grant still reports unlimited=false
const gateB = await call('GET', 'high-gate', null, 'session=' + SID);
if (gateB.payload && gateB.payload.unlimited === false) ok.push('bounded grant reports unlimited=false');
else fail.push('bounded grant unlimited flag: ' + JSON.stringify(gateB.payload));

console.log('HIGH GEAR CONSENT-GATE TEST');
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL HIGH-GATE CHECKS PASSED');