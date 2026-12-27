// Holds the style sheets to three things: a colour, a size or a time that a rule asks for is there, only tokens.css gives
// its names a value, and every sheet is in the page once, in the order of styles/index.ts.
// build-web.js holds what it has built to them. By itself, which is a part of `npm run lint`, this takes the sheets through
// the part of Expo that builds them, so that a fault is found without a whole build.
const { Buffer } = require('node:buffer');
const { readdirSync, readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { basename, join, relative } = require('node:path');

const { compiled, src } = require('./load-app');

// The parser that Expo's build reads every style sheet with. It comes with Expo, so Expo is asked where it is.
const lightningcss = createRequire(createRequire(require.resolve('expo/metro-config')).resolve('@expo/metro-config'))('lightningcss');

const app = join(src, '..');
const styles = join(src, 'features', 'desktop', 'styles');
const TOKENS = 'tokens.css';

// ---------- the names ----------

/** What only a script gives a value, on an element. The build reads that from the script itself. */
const BY_SCRIPTS = ['--b', '--cell', '--kinds', '--more', '--share', '--w', '--x'];

/** The names that a sheet gives a value, and those that it asks for with nothing to take in their place, each with its rule. */
function namesIn(css) {
  const lines = css.split('\n');
  const gives = [];
  const asks = [];
  let rule = '';
  lightningcss.transform({
    filename: 'sheet.css',
    code: Buffer.from(css),
    visitor: {
      Rule: {
        style({ value: { loc } }) {
          [rule] = lines[loc.line].slice(loc.column - 1).split('{', 1);
        },
      },
      RuleExit: {
        style() {
          rule = '';
        },
      },
      Declaration: {
        // A property that the parser does not know comes here as well.
        custom({ name }) {
          if (name.startsWith('--')) gives.push({ name, rule });
        },
      },
      Variable({ name, fallback }) {
        if (!fallback) asks.push({ name: name.ident, rule });
      },
    },
  });
  return { gives, asks };
}

/** What is wrong with the names in the sheets and, when there is one, in the script beside them (`namesInScript`). */
function faultsOfNames(sheets, script) {
  const all = sheets.map(({ name, css }) => ({ sheet: name, ...namesIn(css) }));
  const givenBy = (some) => some.flatMap(({ gives }) => gives.map(({ name }) => name));
  const tokens = new Set(givenBy(all.filter(({ sheet }) => sheet === TOKENS)));
  const given = new Set([...(script?.gives ?? BY_SCRIPTS), ...givenBy(all)]);
  const within = (rule) => (rule ? ` in "${rule.trim()}"` : '');
  const hint = script ? '' : ' If a script does, it belongs in BY_SCRIPTS in dev/check-styles.js.';
  return [
    ...all.flatMap(({ sheet, gives, asks }) => [
      ...gives.filter(({ name }) => sheet !== TOKENS && tokens.has(name)).map(({ name, rule }) => `${sheet} gives ${name} a value${within(rule)}, and only ${TOKENS} may.`),
      ...asks.filter(({ name }) => !given.has(name)).map(({ name, rule }) => `${sheet} asks for ${name}${within(rule)}, and nothing gives it a value.${hint}`),
    ]),
    ...(script?.asks ?? []).filter((name) => !given.has(name)).map((name) => `The script asks for ${name}, and nothing gives it a value.`),
  ];
}

// ---------- the order ----------

/** The names of the sheets as styles/index.ts loads them. It is run here, and what it asks for is written down. */
function sheetsInOrder() {
  const names = [];
  new Function('require', 'exports', compiled(join(styles, 'index.ts')))((name) => names.push(basename(name)), {});
  return names;
}

/** The names of those that lie beside styles/index.ts. */
const sheetsThere = () => readdirSync(styles).filter((name) => name.endsWith('.css'));

/** What is wrong with the order itself, beside the sheets that are there. */
function faultsOfOrder(order, there) {
  return [
    ...order.filter((name, at) => order.indexOf(name) < at).map((name) => `styles/index.ts loads ${name} twice.`),
    ...there.filter((name) => !order.includes(name)).map((name) => `styles/index.ts does not load ${name}, which lies beside it.`),
  ];
}

function placesOf(text, page) {
  const places = [];
  for (let at = page.indexOf(text); text && at >= 0; at = page.indexOf(text, at + 1)) places.push(at);
  return places;
}

/** What is wrong with the sheets in a page, which has the whole text of each of them inside it (first-screen.js). */
function faultsOfPage(page, sheets, order) {
  const names = sheets.flatMap(({ name, css }) => placesOf(css, page).map((at) => ({ name, at }))).sort((one, other) => one.at - other.at).map(({ name }) => name);
  const faults = [
    ...order.filter((name) => !names.includes(name)).map((name) => `${name} is not in the page.`),
    ...[...new Set(names)].filter((name) => names.indexOf(name) < names.lastIndexOf(name)).map((name) => `${name} is in the page more than once.`),
    ...names.filter((name) => !order.includes(name)).map((name) => `${name} is in the page, and styles/index.ts does not load it.`),
  ];
  if (faults.length > 0) return faults;
  const at = names.findIndex((name, nth) => name !== order[nth]);
  return at < 0 ? [] : [`${names[at]} comes before ${order[at]} in the page, and after it in styles/index.ts.`];
}

// ---------- by itself ----------

/** The sheets as a browser is given them. */
function builtSheets(names) {
  const { transformer, transformerPath } = require('../metro.config');
  const { transform } = require(transformerPath);
  return Promise.all(
    names.map(async (name) => {
      const path = join(styles, name);
      const { output } = await transform(transformer, app, relative(app, path), readFileSync(path), { platform: 'web', type: 'module', dev: false, minify: true });
      return { name, css: output[0].data.css.code };
    }),
  );
}

async function check() {
  const there = sheetsThere();
  const faults = [...faultsOfOrder(sheetsInOrder(), there), ...faultsOfNames(await builtSheets(there))];
  for (const fault of faults) console.error(fault);
  if (faults.length > 0) process.exitCode = 1;
}

if (require.main === module) check();

module.exports = { faultsOfNames, faultsOfOrder, faultsOfPage, sheetsInOrder, sheetsThere };
