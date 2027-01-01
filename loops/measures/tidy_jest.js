// Runs files of the app's tests with its own Jest, for `tidy_runs.py`, and writes a line for each file: how each test
// ended and which lines of the app it ran.
//
//   node tidy_jest.js <what to run>.json      {"folder", "files", "out", "workers", "record", "order", "fault"}
//
// It is also what Jest is given in place of Babel: Babel as always, and one file with a planted fault in it. Nothing in
// the checkout is written, so a run that is stopped leaves no fault behind.
const fs = require('node:fs');
const path = require('node:path');

/** The settings of the app's own Jest, with this file in the place of Babel when a fault is planted. A checkout from before
 * there were two kinds of tests has them in package.json. */
function settings(app, told) {
  const file = path.join(app, 'jest.config.js');
  const { projects, ...own } = fs.existsSync(file) ? require(file) : { projects: [JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')).jest] };
  const preset = require(require.resolve('jest-expo/jest-preset', { paths: [app] }));
  const babelOf = (transform) => Object.entries(transform).find(([, use]) => Array.isArray(use) && /babel-jest/.test(use[0]));
  const kinds = projects.map((kind) => {
    const [key, [babel, options]] = babelOf(kind.transform ?? preset.transform);
    const transform = { [key]: [__filename, { babel, options, fault: told.fault ?? null }] };
    const each = told.record ? { setupFilesAfterEnv: [path.join(__dirname, 'tidy_each.js')], globals: { ...kind.globals, __tidy: told.out } } : {};
    return { ...kind, rootDir: app, transform, ...each };
  });
  const order = told.fault ? { testSequencer: path.join(__dirname, 'tidy_order.js') } : {};
  return { ...own, rootDir: app, projects: kinds, reporters: [[__filename, told]], ...order };
}

function test(told) {
  const app = path.join(told.folder, 'app');
  process.chdir(app);
  const args = ['--config', JSON.stringify(settings(app, told)), '--runTestsByPath', ...told.files, '--silent', '--forceExit'];
  if (told.workers === 1) args.push('--runInBand');
  else args.push(`--maxWorkers=${told.workers}`);
  if (told.record) args.push('--coverage', '--coverageReporters=none');
  if (told.order != null) args.push('--randomize', `--seed=${told.order}`);
  if (told.fault) args.push('--testTimeout=15000');
  return require(require.resolve('jest', { paths: [app] })).run(args);
}

/** Writes a line for each file of tests. What each test ran is told by `tidy_each.js`, beside the file it writes. */
class Reporter {
  constructor(_, told) {
    this.told = told;
    fs.writeFileSync(told.out, '');
  }
  onTestFileStart() {
    this.before = process.cpuUsage();
  }
  onTestResult(_, result) {
    const inside = (file) => path.relative(this.told.folder, file).replaceAll('\\', '/');
    const lines = `${this.told.out}.${path.basename(result.testFilePath)}.lines`;
    const ran = fs.existsSync(lines) ? JSON.parse(fs.readFileSync(lines, 'utf8')) : null;
    if (ran) fs.unlinkSync(lines);
    const named = (seen) => Object.fromEntries(Object.entries(seen ?? {}).map(([file, all]) => [inside(file), all]));
    const cases = result.testResults.map((t) => ({ name: t.fullName, said: t.status, seconds: (t.duration ?? 0) / 1000, lines: named(ran?.[t.fullName]) }));
    const said = result.testExecError ? 'broken' : result.numFailingTests ? 'failed' : 'passed';
    const seconds = (result.perfStats.end - result.perfStats.start) / 1000;
    const used = process.cpuUsage(this.before); // the tests run in this very process, one file after the other
    const work = (used.user + used.system) / 1e6;
    fs.appendFileSync(this.told.out, JSON.stringify({ test: inside(result.testFilePath), said, why: result.testExecError?.message, seconds, work, cases, lines: named(ran?.['']) }) + '\n');
    if (this.told.fault && !this.told.every && said !== 'passed') process.exit(1); // Jest's own --bail runs the other files all the same
  }
}

function createTransformer({ babel, options, fault }) {
  const real = require(babel).default.createTransformer(options);
  const same = (file) => fault && path.resolve(file).toLowerCase() === path.resolve(fault.file).toLowerCase();
  const own = (o) => ({ ...o, transformerConfig: options });
  return {
    canInstrument: true,
    getCacheKey: (text, file, o) => real.getCacheKey(same(file) ? fault.text : text, file, own(o)),
    // `tidy_each.js` is no part of the app, and is run as it is written.
    process: (text, file, o) => (path.dirname(file) === __dirname ? { code: text } : real.process(same(file) ? fault.text : text, file, own(o))),
  };
}

module.exports = Object.assign(Reporter, { default: Reporter, createTransformer });

if (require.main === module) test(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
