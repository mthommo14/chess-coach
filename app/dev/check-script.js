// What is in the script that a browser loads, by the source map that Expo writes beside it, which names every file that
// went into it. The packages of the phone app are twice as much script as the workspace.
const ts = require('typescript');

/** The packages of the workspace. eslint.config.js lets its files import no others. */
const PACKAGES = ['chess.js', 'marked', 'react', 'react-dom'];
/** What React brings with it, and what Expo puts into every script: a few small files. */
const BROUGHT = ['@babel/runtime', '@expo/cli', '@react-native/js-polyfills', 'scheduler'];

/** The files that a source map names. Expo's has a map in it for every file. */
const filesIn = (map) => map.sections?.flatMap((section) => filesIn(section.map)) ?? map.sources;

const packageOf = (file) => /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1];

/** What is wrong with the packages in a script that is made of these files. */
function faultsOfPackages(files) {
  const found = Map.groupBy(files.filter(packageOf), packageOf);
  return [
    ...[...found].filter(([name]) => !PACKAGES.includes(name) && !BROUGHT.includes(name)).map(([name, those]) => `The script has ${name} in it, which is not for a browser: ${those[0]}${those.length > 1 ? ` and ${those.length - 1} more` : ''}.`),
    ...PACKAGES.filter((name) => !found.has(name)).map((name) => `The script has no ${name} in it. If that is right, take it out of PACKAGES in dev/check-script.js.`),
  ];
}

const MAPPED = '\n//# sourceMappingURL=';

/** The script as it is without a source map: the last lines say where the map is. */
function withoutMap(code) {
  const end = code.lastIndexOf(MAPPED);
  if (end < 0) throw new Error('The script does not say where its source map is.');
  return code.slice(0, end);
}

/**
 * The names of the styles that a script gives a value on an element, and those that it asks for. One that it puts together
 * from pieces is in neither.
 */
function namesInScript(code) {
  const gives = new Set();
  const asks = new Set();
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      const { parent, text } = node;
      const given = parent.name === node || (ts.isCallExpression(parent) && parent.arguments[0] === node && parent.expression.name?.text === 'setProperty');
      if (ts.isStringLiteralLike(node) && /^--[\w-]*\w$/.test(text)) (given ? gives : asks).add(text);
      for (const [, name] of text.matchAll(/var\((--[\w-]+)\)/g)) asks.add(name);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('script.js', code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS));
  return { gives: [...gives], asks: [...asks] };
}

module.exports = { PACKAGES, faultsOfPackages, filesIn, namesInScript, withoutMap };
