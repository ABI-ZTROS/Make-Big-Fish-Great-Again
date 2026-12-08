import { pathToFileURL } from 'node:url';
const w = 'D:/Documents/deepseek-harness/default-workspace/mbfga-plugin';
const mod = await import(pathToFileURL(w + '/lib/index.js').href);

const ok = [], fail = [];
const { GEARS, DEFAULT_GEAR, promptForGear } = mod;

// 1) seven gears (six intensity + the full-auto meta gear), all valid
if (GEARS.length === 7) ok.push('GEARS.length = 7 (6 intensity + auto)'); else fail.push('gear count ' + GEARS.length);
for (const g of GEARS) if (!g.id || !g.zh || !g.en) fail.push('gear missing label ' + JSON.stringify(g));
const ids = new Set(GEARS.map((g) => g.id));
if (ids.size === 7) ok.push('all gear ids unique'); else fail.push('duplicate ids');
if (ids.has('auto')) ok.push('auto gear present'); else fail.push('auto gear missing');

// 2) default valid
if (ids.has(DEFAULT_GEAR)) ok.push('DEFAULT_GEAR valid = ' + DEFAULT_GEAR); else fail.push('bad default ' + DEFAULT_GEAR);

// 3) prompt bodies distinct, ordered by intensity (auto excluded: it is a meta gear)
const CONCRETE = GEARS.filter((g) => g.id !== 'auto');
const lens = CONCRETE.map((g) => ({ id: g.id, len: promptForGear(g.id).length }));
lens.sort((a, b) => a.len - b.len);
ok.push('length asc: ' + lens.map((x) => x.id + ':' + x.len).join(', '));
if (promptForGear('conservative').includes('MINIMAL')) ok.push('conservative frames a MINIMAL mandate'); else fail.push('conservative lacks MINIMAL mandate');
const last = lens[lens.length - 1];
if (last.id === 'heavy-engineering' || last.id === 'insane') ok.push('most intense longest'); else fail.push('longest not intense: ' + last.id);

// 3b) full-auto prompt delegates the choice and carries the hard rules
const autoP = promptForGear('auto');
if (autoP.includes('FULL AUTO') && autoP.includes('MUST pick exactly one gear') && autoP.includes('Step 1')) ok.push('auto prompt FORCES a per-turn gear pick');
else fail.push('auto prompt missing delegation wording');
if (autoP.includes('MBFGA HARD RULES')) ok.push('auto prompt carries hard rules'); else fail.push('auto prompt missing hard rules');

// 4) each prompt header present
for (const g of GEARS) {
  const p = promptForGear(g.id);
  if (!p.startsWith('[MBFGA ')) fail.push(g.id + ' no header');
  if (p.length < 80) fail.push(g.id + ' too short');
}

// 5) distinct bodies
const bodies = GEARS.map((g) => promptForGear(g.id));
if (new Set(bodies).size === GEARS.length) ok.push(GEARS.length + ' distinct prompt bodies'); else fail.push('bodies not distinct');

console.log('MODULE = ' + w);
if (fail.length) { fail.forEach((x) => console.log('  \u2717 ' + x)); process.exit(1); }
ok.forEach((x) => console.log('  \u2713 ' + x));
console.log('ALL PASS');