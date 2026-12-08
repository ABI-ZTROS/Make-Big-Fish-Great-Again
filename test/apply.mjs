// Verify MBFGA apply() mounts against a minimal fake Cordis ctx, exercising the
// three extension points used: systemPrompt.section, tools.register, webServer.register.
import { pathToFileURL } from 'node:url';
const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
const registrations = { sections: [], tools: [], servers: [], effects: [], on: [] };

function makeCtx() {
  const closer = () => {};
  return {
    systemPrompt: { section (s) { registrations.sections.push(s); return closer; } },
    tools: { register (t) { registrations.tools.push(t); return closer; } },
    webServer: { register (o) { registrations.servers.push(o); return closer; } },
    effect (fn, label) { registrations.effects.push({ label, fn }); return fn; },
    on () { registrations.on.push(arguments); return closer; },
  };
}

// apply must not throw when mounted and must register all three extension points
let ctx;
try {
  ctx = makeCtx();
  mod.apply(ctx, { defaultGear: 'quite-aggressive' });
  ok.push('apply() mounted without throwing');
} catch (e) {
  fail.push('apply() threw: ' + (e && e.stack || e));
}

if (registrations.sections.length === 3) ok.push('registered 3 systemPrompt sections (gear + hard-rules + protocol)');
else fail.push('sections=' + registrations.sections.length);
const sec = registrations.sections[0];
if (sec) {
  if (sec.name === 'mbfga:gear') ok.push('section[0] name = mbfga:gear'); else fail.push('section[0] name ' + sec.name);
  if (typeof sec.order === 'number' && sec.order === 20050) ok.push('section[0] order = 20050'); else fail.push('section[0] order ' + sec.order);
  if (typeof sec.text === 'function') {
    ok.push('section[0].text is a function');
    // resolve for a fake agent context (no session id -> falls to default 'quite-aggressive')
    const out = sec.text({ agent: { session: { header: { id: null } } } });
    if (typeof out === 'string' && out.startsWith('[MBFGA ')) ok.push('section[0].text resolves to a prompt string (len ' + out.length + ')');
    else fail.push('section[0].text returned: ' + out);
    if (out && out.includes('相当激进') && out.includes('Quite Aggressive')) ok.push('defaultGear respected in resolution (no-session fallback)');
    else fail.push('defaultGear not applied: ' + out);
  } else fail.push('section[0].text not a function');
}
// system-level hard-rules section: unconditional, ordered after gear, carries the 11 rules
const hr = registrations.sections[1];
if (hr) {
  if (hr.name === 'mbfga:hard-rules') ok.push('section[1] name = mbfga:hard-rules'); else fail.push('section[1] name ' + hr.name);
  if (typeof hr.order === 'number' && hr.order === 20060) ok.push('section[1] order = 20060 (after gear)'); else fail.push('section[1] order ' + hr.order);
  if (typeof hr.text === 'function') {
    const out = hr.text({ agent: { session: { header: { id: null } } } });
    if (typeof out === 'string' && out.includes('[MBFGA HARD RULES]') && out.includes('执行链') && out.includes('去神圣化'))
      ok.push('section[1].text resolves HARD_RULES (11-rule body present)');
    else fail.push('section[1].text missing hard-rule body: ' + (out || '').slice(0, 120));
    // rule 12 = long-task anti-litigation re-anchor clause
    if (typeof out === 'string' && out.includes('长任务反抽风') && out.includes('LONG-TASK RE-ANCHOR'))
      ok.push('rule 12 present: long-task anti-litigation clause');
    else fail.push('rule 12 (长任务反抽风) missing from HARD_RULES');
    // rule 13 = privilege wall must-ask, no self-elevation
    if (typeof out === 'string' && out.includes('权限墙必提问') && out.includes('PRIVILEGE WALL') && out.includes('ask_user_question'))
      ok.push('rule 13 present: privilege wall -> must ask, no self-elevation');
    else fail.push('rule 13 (权限墙必提问) missing from HARD_RULES');
    // rule 14 = ambiguity must ask, never invent a mandate
    if (typeof out === 'string' && out.includes('表达不清必提问') && out.includes('AMBIGUITY') && out.includes('NEVER INVENT A MANDATE'))
      ok.push('rule 14 present: ambiguity -> must ask, never invent mandate');
    else fail.push('rule 14 (表达不清必提问) missing from HARD_RULES');
    // rule 15 = read once -> conclude (no re-read loop)
    if (typeof out === 'string' && out.includes('读完即决断') && out.includes('READ ONCE'))
      ok.push('rule 15 present: read once -> conclude, no re-read loop');
    else fail.push('rule 15 (读完即决断) missing from HARD_RULES');
    // rule 16 = decide on evidence, no safety-hedging
    if (typeof out === 'string' && out.includes('证据即决断') && out.includes('DECIDE ON EVIDENCE'))
      ok.push('rule 16 present: decide on evidence, no safety hedging');
    else fail.push('rule 16 (证据即决断) missing from HARD_RULES');
  } else fail.push('section[1].text not a function');
} else fail.push('hard-rules section missing');

// section[2] = invocation protocol (merged in from NoShitOutPut)
const proto = registrations.sections[2];
if (proto) {
  if (proto.name === 'mbfga:protocol') ok.push('section[2] name = mbfga:protocol'); else fail.push('section[2] name ' + proto.name);
  if (proto.order === 20070) ok.push('section[2] order = 20070 (after hard rules)'); else fail.push('section[2] order ' + proto.order);
  if (typeof proto.text === 'function') {
    const out = proto.text({ agent: { session: { header: { id: null } } } });
    if (typeof out === 'string' && out.includes('[MBFGA INVOCATION PROTOCOL]') && out.includes('native tool call'))
      ok.push('section[2] resolves the invocation protocol');
    else fail.push('section[2] text missing protocol: ' + (out || '').slice(0, 120));
    if (typeof out === 'string' && out.includes('written as text is a FAILED action'))
      ok.push('protocol states fake calls are failed actions');
    else fail.push('protocol missing failed-action rule');
  } else fail.push('section[2].text not a function');
} else fail.push('protocol section missing');

if (registrations.tools.length === 1) ok.push('registered 1 tool');
else fail.push('tools=' + registrations.tools.length);
const tool = registrations.tools[0];
if (tool) {
  if (tool.name === 'mbfga_set_gear') ok.push('tool name = mbfga_set_gear');
  else fail.push('tool name ' + tool.name);
  const params = tool.parameters;
  // Regression guard: the wire schema MUST be an object-rooted JSON Schema.
  // A stubbed defineTool once left this as a bare property map, so `type` was
  // undefined and the model API rejected every new session's first turn with
  // "schema must be a JSON Schema of 'type: \"object\"', got 'type: null'".
  if (params && params.type === 'object') ok.push('tool parameters.type === "object"');
  else fail.push('tool parameters.type must be "object", got ' + JSON.stringify(params && params.type));
  const gearParam = params && params.properties && params.properties.gear;
  // Full-auto is a meta gear: the agent-facing enum now includes every gear id
  // (including 'auto' and the high gears, which are selectable inside full-auto).
  const ALL_GEAR_IDS = mod.GEARS.map((g) => g.id);
  if (gearParam && gearParam.enum && gearParam.enum.length === ALL_GEAR_IDS.length
      && ALL_GEAR_IDS.every((g) => gearParam.enum.includes(g)))
    ok.push('tool gear param enum = all gears incl. auto (' + ALL_GEAR_IDS.length + ')');
  else fail.push('tool gear param missing/incorrect: ' + JSON.stringify(params));
  if (params && Array.isArray(params.required) && params.required.indexOf('gear') >= 0)
    ok.push('tool parameters.required includes "gear"');
  else fail.push('tool parameters.required missing "gear": ' + JSON.stringify(params && params.required));
  if (typeof tool.execute === 'function') ok.push('tool.execute is a function');
  else fail.push('tool.execute not a function');
}

if (registrations.effects.length === 1) ok.push('1 ctx.effect (ui routes)');
else fail.push('effects=' + registrations.effects.length);

// Real Cordis RUNS effect callbacks (which return disposers). Simulate that so
// the webServer registration captured inside the effect body is observed.
for (const eff of registrations.effects) {
  try { eff.fn(); } catch (e) { fail.push('effect threw: ' + (e && e.stack || e)); }
}
if (registrations.servers.length === 1) ok.push('webServer registered after effect ran');
else fail.push('servers after effects=' + registrations.servers.length);
const srv = registrations.servers[0];
if (srv && srv.kind === 'prefix' && srv.path === '/mbfga' && typeof srv.handler === 'function') ok.push('server prefix /mbfga with handler');
else fail.push('server: ' + JSON.stringify(srv));

// Execute the tool's execute() with a fake exec to confirm it returns the intended shape
(async () => {
  try {
    const res = await tool.execute({ gear: 'quite-aggressive' }, { agent: { session: { header: { id: 'sess-1' } } } });
    if (res && res.ok === true && res.gear === 'quite-aggressive') ok.push('tool.execute sets gear and returns {ok,gear,session}');
    else fail.push('tool.execute result: ' + JSON.stringify(res));
  } catch (e) { fail.push('tool.execute threw: ' + (e && e.stack || e)); }

  console.log('APPLY INTEGRATION TEST');
  if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
  ok.forEach((x) => console.log('  \u2713 ' + x));
  console.log('ALL APPLY CHECKS PASSED');
})();