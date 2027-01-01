// The packages of package-lock.json, as `npm ci` leaves them, but only fetched when they are not there yet: it takes a
// minute or two, and the gate needs them for the lint and again for the tests.
//
//   node dev/packages.js
const { spawnSync } = require('node:child_process');
const { statSync } = require('node:fs');
const { dirname, join } = require('node:path');

const app = dirname(require.resolve('../package.json'));

const changed = (...name) => statSync(join(app, ...name), { throwIfNoEntry: false })?.mtimeMs ?? 0;

// npm writes this last, so a fetch that was cut short is done again.
const fetched = changed('node_modules', '.package-lock.json');
if (fetched <= Math.max(changed('package.json'), changed('package-lock.json'))) {
  const { status } = spawnSync('npm ci --no-audit --no-fund', { cwd: app, stdio: 'inherit', shell: true });
  process.exit(status ?? 1);
}
