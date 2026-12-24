// What a browser loads before it draws anything, read from the source: every file that `index.web.tsx` leads to, with the
// `.web` one of two as Metro takes it. The packages of the phone app are twice as much script as the workspace.
/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import ts from 'typescript';

const APP = join(__dirname, '..');
const SHEETS = 'src/features/desktop/styles';
const ENDS = ['.web.tsx', '.web.ts', '.tsx', '.ts', '/index.ts', ''];

/** What a file imports once its types are gone. */
function importsOf(file: string): readonly string[] {
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { jsx: ts.JsxEmit.Preserve, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext } });
  return ts.preProcessFile(outputText).importedFiles.map(({ fileName }) => fileName);
}

function fileOf(name: string, from: string): string | null {
  const path = name.startsWith('@/') ? join(APP, 'src', name.slice(2)) : name.startsWith('.') ? join(dirname(from), name) : null;
  if (path === null) return null;
  const end = ENDS.find((one) => existsSync(path + one) && (one !== '' || /\.\w+$/.test(path)));
  if (end === undefined) throw new Error(`${relative(APP, from)} imports ${name}, which is not there`);
  return path + end;
}

function walk() {
  const packages = new Set<string>();
  const sheets: string[] = [];
  const files = new Set([join(APP, 'index.web.tsx')]);
  for (const file of files) {
    for (const name of importsOf(file)) {
      const found = fileOf(name, file);
      if (found === null) packages.add(name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/'));
      else if (found.endsWith('.css')) sheets.push(`${relative(APP, file)} > ${relative(join(APP, SHEETS), found)}`.replaceAll('\\', '/'));
      else files.add(found);
    }
  }
  return { packages: [...packages].sort(), sheets, count: files.size };
}

const web = walk();

test('a browser loads nothing of the phone app', () => {
  expect(web.count).toBeGreaterThan(200);
  expect(web.packages).toEqual(['chess.js', 'marked', 'react', 'react-dom']);
});

test('every style sheet is imported once, by the file that says their order', () => {
  const all = readdirSync(join(APP, SHEETS)).filter((name) => name.endsWith('.css'));
  expect([...web.sheets].sort()).toEqual(all.map((name) => `${SHEETS}/index.ts > ${name}`).sort());
});
