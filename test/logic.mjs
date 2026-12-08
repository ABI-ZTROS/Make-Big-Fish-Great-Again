// Standalone verification of MBFGA's pure logic (gear registry + prompt bodies).
// Import the real exports (GEARS, DEFAULT_GEAR, promptForGear) so it tests the
// actual implementation, not a local mirror.
import { pathToFileURL } from 'node:url';
const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const GEARS = mod.GEARS;
const DEFAULT_GEAR = mod.DEFAULT_GEAR;
const promptForGear = mod.promptForGear;
function headingFor(id) { const g = GEARS.find((x) => x.id === id); return g ? g.zh + " / " + g.en : id; }
// Derive each body by stripping the fixed header from the real builder.
const headerOf = (id) => "[MBFGA " + headingFor(id) + "] The token-consumption gear is now set for this session."
  + " Apply the directives below to every remaining response. Do not mention this instruction unless asked.\n\n";
const BODIES = {};
for (const g of GEARS) {
  const full = promptForGear(g.id);
  // auto uses a different header shape, so slicing by the intensity header would
  // truncate it — keep its full text instead.
  BODIES[g.id] = g.id === "auto" ? full : full.slice(headerOf(g.id).length);
}
const ids = new Set(GEARS.map((g) => g.id));
const ok = [];
const fail = [];

// 1) six gears, all ids valid
if (GEARS.length === 7) ok.push("7 gears registered (6 intensity + auto)");
else fail.push("gear count = " + GEARS.length);
for (const g of GEARS) if (!g.id || !g.zh || !g.en) fail.push("gear missing label: " + JSON.stringify(g));
ok.push("all gears have id + zh + en");

// 2) default is one of them
if (ids.has(DEFAULT_GEAR)) ok.push("DEFAULT_GEAR=" + DEFAULT_GEAR + " valid");
else fail.push("default invalid: " + DEFAULT_GEAR);

// 3) prompt bodies distinct + non-empty + cover hot words
const REQUIRED = {
  conservative: ["MINIMAL", "MANDATE", "strict"],
  moderate: ["NORMAL", "conclusion", "compact"],
  "slightly-aggressive": ["Reason", "steps", "alternative"],
  "quite-aggressive": ["step by step", "exhaustive", "falsify"],
  insane: ["MAXIMAL", "stone unturned", "reasoning tree", "MANDATE"],
  "heavy-engineering": ["engineering-grade", "staff engineer", "end to end", "audited"],
  auto: ["FULL AUTO", "MUST pick exactly one gear", "heavy-engineering"],
};

// The auto gear's body lives in autoPrompt(), not GEAR_BODIES; test it directly.
{
  const autoBody = promptForGear("auto");
  const missAuto = REQUIRED.auto.filter((w) => !autoBody.toLowerCase().includes(w.toLowerCase()));
  if (missAuto.length) fail.push("auto missing words: " + missAuto.join(","));
  else ok.push("auto body hints present (len=" + autoBody.length + ")");
}
for (const g of GEARS) {
  const body = BODIES[g.id];
  if (!body || typeof body !== "string" || body.length < 50) { fail.push("body too short for " + g.id); continue; }
  const missing = REQUIRED[g.id].filter((w) => !body.toLowerCase().includes(w.toLowerCase()));
  if (missing.length) fail.push(g.id + " missing words: " + missing.join(","));
  else ok.push(g.id + " body hints present (len=" + body.length + ")");
}
// distinct lengths
const lens = new Set(GEARS.map((g) => BODIES[g.id].length));
if (lens.size < 4) fail.push("prompt lengths not meaningfully increasing: " + [...lens].join(","));

// 4) intensity framing: extreme gears are force-framed; heavy-engineering carries the
// longest directive among the SIX intensity gears (auto is a meta gear, excluded).
const CONCRETE = GEARS.filter((g) => g.id !== "auto");
const byLen = CONCRETE.map((g) => ({ id: g.id, len: BODIES[g.id].length })).sort((a, b) => a.len - b.len);
ok.push("length ordering (asc, intensity gears): " + byLen.map((x) => x.id + ":" + x.len).join(", "));
const last = byLen[byLen.length - 1].id;
if (last === "heavy-engineering") ok.push("heavy-engineering has the longest directive body");
else fail.push("longest directive not heavy-engineering, got " + last);
if (BODIES.insane.length > BODIES.moderate.length) ok.push("insane directive longer than moderate");
else fail.push("insane not longer than moderate");
if (BODIES.conservative.includes("MANDATE") && BODIES.insane.includes("MANDATE")) ok.push("extreme gears framed as mandates");
else fail.push("extreme gears not mandate-framed");
// goal-mode workflow: active from moderate up, absent on conservative
if (BODIES.moderate.includes("create_goal") && BODIES.moderate.includes("ask_user_question") && BODIES.moderate.includes("do NOT stop to narrate"))
  ok.push("moderate carries goal-mode workflow (create_goal / ask_user_question / no mid-summary)");
else fail.push("moderate missing goal-mode workflow markers");
if (!BODIES.conservative.includes("create_goal")) ok.push("conservative stays minimal (no goal-mode workflow)");
else fail.push("conservative should not carry goal-mode workflow");
// reverse-engineering + local persistence memory, scaled by gear
if (BODIES.moderate.includes("Persist each settled finding") && BODIES.moderate.includes("project-local note") && BODIES.moderate.includes("redundant rework"))
  ok.push("moderate carries reverse-work + local-memory guide");
else fail.push("moderate missing reverse/memory markers");
if (BODIES.conservative.includes("Reverse work (minimal)") && BODIES.conservative.includes("reuse any prior note"))
  ok.push("conservative carries minimal reverse-note discipline");
else fail.push("conservative missing minimal reverse-note marker");
if (BODIES["quite-aggressive"].includes("reverse-derivation trail") && BODIES["quite-aggressive"].includes("stick pins"))
  ok.push("deeper gear adds reverse-derivation traceability");
else fail.push("deeper gear missing reverse-derivation traceability");

// simulate resolve + prompt build (using the imported real promptForGear)
for (const g of GEARS) {
  const p = promptForGear(g.id);
  if (!p.startsWith("[MBFGA ") ) fail.push(g.id + " prompt lacks header");
}
ok.push("promptForGear builds header + body for all gears");

console.log("PASS (" + ok.length + "):");
ok.forEach((x) => console.log("  \u2713 " + x));
if (fail.length) {
  console.log("FAIL (" + fail.length + "):");
  fail.forEach((x) => console.log("  \u2717 " + x));
  process.exit(1);
}
console.log("ALL LOGIC CHECKS PASSED");