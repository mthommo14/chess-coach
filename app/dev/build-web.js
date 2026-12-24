// Builds the web app into a folder, `dist` unless another one is named, and finishes the page for it. Everything that needs
// a build comes here: scripts/start.sh, scripts/start.ps1, scripts/deploy.sh and the verify skill.
//
//   npm run build:web
//   npm run build:web -- ../.scratch_mine/dist
const { spawnSync } = require('node:child_process');
const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');

const { withFirstScreen } = require('./first-screen');

const app = dirname(require.resolve('../package.json'));

/**
 * The page with a line at its head that asks for the script of the app before anything else. Its name says what is in it, so
 * it is only known after the export, and Expo itself names it last of all, behind every style sheet.
 */
function withScriptFirst(page) {
  const scripts = [...page.matchAll(/<script src="(\/_expo\/[^"]+\.js)" defer>/g)].map(([, src]) => src);
  if (scripts.length === 0) throw new Error('The page names no script of the app.');
  const lines = scripts.map((src) => `<link rel="preload" as="script" fetchpriority="high" href="${src}" />`);
  const head = '<meta charset="utf-8" />';
  if (!page.includes(head)) throw new Error('The page has no place for the script at its head.');
  return page.replace(head, () => `${head}\n    ${lines.join('\n    ')}`);
}

async function build(folder) {
  // The project's own Expo, without a shell: a name with a space in it stays one name.
  const cli = join(app, 'node_modules', 'expo', 'bin', 'cli');
  const { status } = spawnSync(process.execPath, [cli, 'export', '--platform', 'web', '--output-dir', folder], { cwd: app, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
  const page = join(folder, 'index.html');
  const read = (path) => readFileSync(join(folder, path), 'utf8');
  writeFileSync(page, withScriptFirst(await withFirstScreen(read('index.html'), read)));
}

if (require.main === module) {
  build(resolve(process.argv[2] ?? join(app, 'dist'))).then(
    // The parts of the app that were loaded to draw the first screen have timers of their own.
    () => process.exit(0),
    (error) => {
      console.error(error);
      process.exit(1);
    },
  );
}

module.exports = { withScriptFirst };
