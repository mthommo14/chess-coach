// Lets a script of this folder load the web app's own modules, so that the first screen is drawn by the components
// themselves (first-screen.js). It finds them as Metro does for the browser: `.web` files first, and `@/` for `src/`.
const { existsSync, readFileSync, statSync } = require('node:fs');
const Module = require('node:module');
const { dirname, join } = require('node:path');

const ts = require('typescript');

const src = join(dirname(require.resolve('../package.json')), 'src');
const ENDINGS = ['', '.web.tsx', '.web.ts', '.tsx', '.ts', '/index.web.ts', '/index.tsx', '/index.ts'];
const TYPES = /\.tsx?$/;

const isFile = (path) => existsSync(path) && statSync(path).isFile();

/** The file of the app that is meant by this name in that file, or null when it is a package. */
function fileOf(name, from) {
  const path = name.startsWith('@/') ? join(src, name.slice(2)) : name.startsWith('.') ? join(dirname(from), name) : null;
  if (path === null) return null;
  const found = ENDINGS.map((ending) => path + ending).find(isFile);
  if (!found) throw new Error(`${from} names ${name}, and there is no such file.`);
  return found;
}

/** The module as Node reads it. */
const compiled = (path) =>
  ts.transpileModule(readFileSync(path, 'utf8'), {
    fileName: path,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;

/** From here on `require` takes the files of the app as well. Style sheets say nothing here. */
function takeTheApp() {
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function (name, parent, ...rest) {
    const from = parent?.filename;
    return (from && TYPES.test(from) && fileOf(name, from)) || resolve.call(this, name, parent, ...rest);
  };
  for (const ending of ['.ts', '.tsx']) require.extensions[ending] = (module, path) => module._compile(compiled(path), path);
  require.extensions['.css'] = () => undefined;
}

module.exports = { compiled, fileOf, src, takeTheApp };
