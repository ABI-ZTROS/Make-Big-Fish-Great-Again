// Pre-publish validation. Exits non-zero on any failure.
// Kept in a .cjs file so PowerShell never has to parse JS with Chinese strings.
const fs = require('fs');
const { execFileSync } = require('child_process');

const problems = [];
const ok = [];

// 1) JSON validity + no BOM
for (const f of ['package.json', 'locale/zh.json', 'locale/en.json']) {
  if (!fs.existsSync(f)) { problems.push('missing ' + f); continue; }
  const b = fs.readFileSync(f);
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) { problems.push('BOM in ' + f); continue; }
  try { JSON.parse(b.toString('utf8').replace(/^\uFEFF/, '')); ok.push('json ok ' + f); }
  catch (e) { problems.push('invalid JSON ' + f + ': ' + e.message); }
}

// 2) publish contract
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
if (!pkg.dsh || !pkg.dsh.bundle || !pkg.dsh.bundle.patch) problems.push('missing dsh.bundle.patch');
if (!pkg.license) problems.push('missing license field');
if (!fs.existsSync('LICENSE')) problems.push('missing LICENSE file');
if (!fs.existsSync('README.md')) problems.push('missing README.md');
if (!fs.existsSync('cordis.patch.yml')) problems.push('missing cordis.patch.yml');
if (!Array.isArray(pkg.keywords) || !pkg.keywords.includes('dsh-plugin')) problems.push('keywords missing dsh-plugin');
const deps = pkg.dependencies ? Object.keys(pkg.dependencies) : [];
if (deps.length > 0) problems.push('runtime dependencies present (must be zero): ' + deps.join(','));
else ok.push('zero runtime dependencies');

// 3) bundle must live at repo root
if (!fs.existsSync('lib/index.js')) problems.push('lib/index.js missing at repo root');
if (!fs.existsSync('lib/client.js')) problems.push('lib/client.js missing at repo root');

// 4) all test suites pass
const testDir = 'test';
if (fs.existsSync(testDir)) {
  const files = fs.readdirSync(testDir).filter((f) => f.endsWith('.mjs')).sort();
  let failed = [];
  for (const f of files) {
    try {
      execFileSync(process.execPath, [testDir + '/' + f], { stdio: 'pipe' });
    } catch (e) {
      failed.push(f);
    }
  }
  if (failed.length) problems.push('test suites failed: ' + failed.join(', '));
  else ok.push('all ' + files.length + ' test suites passed');
} else {
  problems.push('test directory missing');
}

// report
for (const o of ok) console.log('  OK   ' + o);
for (const p of problems) console.log('  FAIL ' + p);
if (problems.length) { console.log('\n' + problems.length + ' problem(s)'); process.exit(1); }
console.log('\nall checks passed');
