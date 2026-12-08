// Rewrite package.json repository fields for a given GitHub user.
// Usage: node rewrite-repo.cjs <githubUser>
const fs = require('fs');
const u = process.argv[2];
if (!u) { console.error('usage: node rewrite-repo.cjs <githubUser>'); process.exit(1); }
const j = JSON.parse(fs.readFileSync('package.json', 'utf8'));
j.repository = { type: 'git', url: 'git+https://github.com/' + u + '/mbfga.git' };
j.homepage = 'https://github.com/' + u + '/mbfga#readme';
j.bugs = { url: 'https://github.com/' + u + '/mbfga/issues' };
fs.writeFileSync('package.json', JSON.stringify(j, null, 2) + '\n', 'utf8');
console.log('repository/homepage/bugs -> ' + u + '/mbfga');
