// Regression test for the mbfga_set_gear wire schema.
//
// The model API rejects a tool whose `parameters` is not an object-rooted JSON
// Schema. A stubbed `@deepseek-ai/dsh-tools` under this bundle's node_modules
// once made `defineTool` a no-op, so `parameters` stayed a bare property map and
// `type` was undefined — breaking every new session's first turn with:
//   Invalid schema for function 'mbfga_set_gear':
//   schema must be a JSON Schema of 'type: "object"', got 'type: null'
//
// This test asserts the registered definition is self-contained and correct.
import { pathToFileURL } from 'node:url';

const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
let tool = null;
const ctx = {
  systemPrompt: { section() {} },
  tools: { register(t) { tool = t; return () => {}; } },
  webServer: { register() { return () => {}; } },
  effect(fn) { return fn; },
};
mod.apply(ctx, { defaultGear: 'moderate' });

if (!tool) {
  console.log('  \u2717 no tool registered');
  process.exit(1);
}

// --- the exact contract the model API enforces ---
const p = tool.parameters;
if (p && p.type === 'object') ok.push('parameters.type === "object" (API-required root)');
else fail.push('parameters.type must be "object" — got ' + JSON.stringify(p && p.type));

if (p && p.type !== undefined) ok.push('parameters has an explicit "type" key (not null/undefined)');
else fail.push('parameters.type is absent — the API would report type:null');

// a bare property map leak would show these keys at the top level
const stray = p ? Object.keys(p).filter((k) => k !== 'type' && k !== 'properties' && k !== 'required') : [];
if (stray.length === 0) ok.push('no stray top-level keys (not a leaked flat property map)');
else fail.push('unexpected top-level keys: ' + stray.join(','));

if (p && p.properties && typeof p.properties === 'object') ok.push('parameters.properties is an object');
else fail.push('parameters.properties missing');

// --- gear property ---
// Full-auto is a meta gear, so the enum carries every gear id (auto included);
// high gears are gated at execute() time, not by removing them from the schema.
const gear = p && p.properties && p.properties.gear;
const ids = (mod.GEARS || []).map((g) => g.id);
if (gear && gear.type === 'string' && Array.isArray(gear.enum) && gear.enum.length === ids.length)
  ok.push('properties.gear: string enum with all gears incl. auto (' + ids.length + ')');
else fail.push('properties.gear malformed: ' + JSON.stringify(gear));
if (gear && JSON.stringify(gear.enum) === JSON.stringify(ids))
  ok.push('properties.gear.enum matches all gear ids (auto + high gears included)');
else fail.push('gear enum mismatch: ' + JSON.stringify(gear && gear.enum));

// --- label property ---
const label = p && p.properties && p.properties.label;
if (label && label.type === 'string') ok.push('properties.label: string');
else fail.push('properties.label malformed: ' + JSON.stringify(label));

// --- required ---
if (p && Array.isArray(p.required) && p.required.length === 1 && p.required[0] === 'gear')
  ok.push('required === ["gear"] (label optional)');
else fail.push('required wrong: ' + JSON.stringify(p && p.required));

// --- supported JSON-Schema subset (no exotic keywords) ---
const SUPPORTED = new Set(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const', 'description', 'title', 'default', 'oneOf']);
const badKeywords = [];
const walk = (node, path) => {
  if (!node || typeof node !== 'object') return;
  for (const k of Object.keys(node)) if (!SUPPORTED.has(k)) badKeywords.push(path + '.' + k);
  if (node.properties && typeof node.properties === 'object') for (const [k, v] of Object.entries(node.properties)) walk(v, path + '.properties.' + k);
};
walk(p, 'parameters');
if (badKeywords.length === 0) ok.push('parameters uses only supported JSON-Schema keywords');
else fail.push('unsupported keywords: ' + badKeywords.join(', '));

// --- definition completeness for ctx.tools.register ---
if (typeof tool.name === 'string' && tool.name) ok.push('tool.name present');
else fail.push('tool.name missing');
if (typeof tool.description === 'string' && tool.description.length > 20) ok.push('tool.description present');
else fail.push('tool.description missing/short');
if (typeof tool.execute === 'function') ok.push('tool.execute is a function');
else fail.push('tool.execute missing');
if (tool.output && typeof tool.output.render === 'function') ok.push('tool.output.render is a function');
else fail.push('tool.output.render missing');
if (tool.output && tool.output.schema && tool.output.schema.type === 'object')
  ok.push('output.schema is object-rooted (required by tools.register)');
else fail.push('output.schema must be object-rooted: ' + JSON.stringify(tool.output && tool.output.schema));

// --- execute smoke: valid (low) gear, high gear blocked, unknown rejected ---
const exec = { agent: { session: { header: { id: 'schema-test' } } } };
const good = await tool.execute({ gear: 'quite-aggressive' }, exec);
if (good && good.ok === true && good.gear === 'quite-aggressive') ok.push('execute accepts a low-risk valid gear');
else fail.push('execute valid gear: ' + JSON.stringify(good));
const high = await tool.execute({ gear: 'insane' }, exec);
if (high && high.ok === false && /human-only/i.test(high.error || '')) ok.push('execute blocks a high-risk gear without human consent');
else fail.push('execute high gear must be blocked: ' + JSON.stringify(high));
const bad = await tool.execute({ gear: 'nope' }, exec);
if (bad && bad.ok === false && typeof bad.error === 'string') ok.push('execute rejects an unknown gear');
else fail.push('execute unknown gear: ' + JSON.stringify(bad));

console.log('TOOL SCHEMA REGRESSION TEST');
ok.forEach((x) => console.log('  \u2713 ' + x));
if (fail.length) {
  fail.forEach((x) => console.log('  \u2717 ' + x));
  process.exit(1);
}
console.log('ALL SCHEMA CHECKS PASSED');