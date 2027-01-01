// Builds the web app into a folder, `dist` unless another one is named, looks at what has come out (check-script.js and
// check-styles.js) and finishes the page for it. A build with a fault gets no page, so nobody is served it. Everything that
// needs a build comes here: scripts/start.sh, scripts/start.ps1, scripts/deploy.sh and the verify skill.
//
//   npm run build:web
//   npm run build:web -- ../.scratch_mine/dist
const { spawnSync } = require('node:child_process');
const { readdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { basename, dirname, join, resolve } = require('node:path');

const terser = require('terser');

const { faultsOfPackages, filesIn, namesInScript, withoutMap } = require('./check-script');
const { faultsOfNames, faultsOfOrder, faultsOfPage, sheetsInOrder, sheetsThere } = require('./check-styles');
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

const inFolder = (folder, ending) => readdirSync(folder, { recursive: true }).filter((name) => name.endsWith(ending)).map((name) => join(folder, name));

/**
 * A script with the short names of its variables given once for all of it. Expo gives them file by file, so two files that
 * do the same are written in different letters. In the same letters they pack better: about 5% less is on its way.
 */
async function inSameLetters(script) {
  const { code } = await terser.minify(script, { compress: false, mangle: true, format: { ascii_only: true } });
  return code;
}

/** The script of an export, and the files that are in it. The source map that says so goes: it is not for the site. */
async function takeScript(folder) {
  const parts = await Promise.all(inFolder(join(folder, '_expo', 'static', 'js'), '.js').map(async (path) => {
    const map = `${path}.map`;
    const code = await inSameLetters(withoutMap(readFileSync(path, 'utf8')));
    const files = filesIn(JSON.parse(readFileSync(map, 'utf8')));
    writeFileSync(path, code);
    rmSync(map);
    return { code, files };
  }));
  return { code: parts.map(({ code }) => code).join('\n'), files: parts.flatMap(({ files }) => files) };
}

/** The style sheets of an export, by the names that they have in the source: Expo adds what stands for the text of each. */
const takeSheets = (folder) =>
  inFolder(join(folder, '_expo', 'static', 'css'), '.css').map((path) => ({ name: basename(path).replace(/-[0-9a-f]{32}\.css$/, '.css'), css: readFileSync(path, 'utf8') }));

function stopAt(faults) {
  if (faults.length === 0) return;
  console.error(['The build has no page, because of this:', ...faults].join('\n  '));
  process.exit(1);
}

async function build(folder) {
  // The project's own Expo, without a shell: a name with a space in it stays one name.
  const cli = join(app, 'node_modules', 'expo', 'bin', 'cli');
  const { status } = spawnSync(process.execPath, [cli, 'export', '--platform', 'web', '--source-maps', 'external', '--output-dir', folder], { cwd: app, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
  const page = join(folder, 'index.html');
  const read = (path) => readFileSync(join(folder, path), 'utf8');
  const exported = read('index.html');
  // Where there is a page, scripts/start.sh and the others take it for a build that went well.
  rmSync(page);
  const [script, sheets, order] = [await takeScript(folder), takeSheets(folder), sheetsInOrder()];
  stopAt([...faultsOfPackages(script.files), ...faultsOfOrder(order, sheetsThere()), ...faultsOfNames(sheets, namesInScript(script.code))]);
  const finished = withScriptFirst(await withFirstScreen(exported, read));
  stopAt(faultsOfPage(finished, sheets, order));
  writeFileSync(page, finished);
}

if (require.main === module) {
  require('./full-speed');
  build(resolve(process.argv[2] ?? join(app, 'dist'))).then(
    // The parts of the app that were loaded to draw the first screen have timers of their own.
    () => process.exit(0),
    (error) => {
      console.error(error);
      process.exit(1);
    },
  );
}

module.exports = { takeScript, takeSheets, withScriptFirst };
