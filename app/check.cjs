// Runs before every npm start, so a skipped step gives an answer instead of an error trace. Old Node.js can read this file.
var v = process.versions.node.split('.').map(Number);
var say = '';
if (v[0] < 20 || (v[0] === 20 && v[1] < 11)) say = 'NEPORA needs Node.js 20.11 or newer, and this is ' + process.versions.node + '. Get it from https://nodejs.org, then open a new terminal.';
else if (!require('fs').existsSync(require('path').join(__dirname, 'node_modules', 'viem', 'package.json'))) say = 'One step is missing. Run "npm install" in this folder first, then "npm start" again.';
if (say) { console.error('\n  ' + say + '\n'); process.exit(1); }
