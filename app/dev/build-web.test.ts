/// <reference types="node" />
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { JSDOM } from 'jsdom';

import { takeScript, takeSheets, withScriptFirst } from './build-web';

const SCRIPT = '/_expo/static/js/web/index-0123abcd.js';
/** public/index.html as an export leaves it: the style sheets at the end of the head, and the script at the end of the body. */
const exported = () =>
  readFileSync(join(__dirname, '../public/index.html'), 'utf8')
    .replace('</head>', '<link rel="preload" href="/_expo/static/css/a.css" as="style">\n<link rel="stylesheet" href="/_expo/static/css/a.css"></head>')
    .replace('</body>', `<script src="${SCRIPT}" defer></script>\n</body>`);

test('the page asks for the script of the app before anything else, and for that very one', () => {
  const { document } = new JSDOM(withScriptFirst(exported())).window;
  const [first] = document.querySelectorAll('link');
  expect([first!.rel, first!.getAttribute('as'), first!.getAttribute('fetchpriority')]).toEqual(['preload', 'script', 'high']);
  expect(first!.getAttribute('href')).toBe(document.querySelector('script[src]')!.getAttribute('src'));
  expect(document.querySelectorAll('link[as="script"]')).toHaveLength(1);
  // What it is written in comes before it, or the browser would begin again.
  expect(document.head.firstElementChild!.getAttribute('charset')).toBe('utf-8');
});

test('an export that looks different stops the build and is not served', () => {
  expect(() => withScriptFirst(exported().replace(SCRIPT, '/else.js'))).toThrow('no script');
  expect(() => withScriptFirst(exported().replace('<meta charset="utf-8" />', ''))).toThrow('no place');
});

/** A folder with this script in it as Expo writes one, and a way to put more there. */
function exportOf(script: string) {
  const folder = mkdtempSync(join(tmpdir(), 'build-web-'));
  const write = (path: string, text: string) => {
    mkdirSync(join(folder, path, '..'), { recursive: true });
    writeFileSync(join(folder, path), text);
  };
  write(SCRIPT, `${script}\n//# sourceMappingURL=${SCRIPT}.map\n//# debugId=1`);
  write(`${SCRIPT}.map`, JSON.stringify({ sections: [{ map: { sources: ['/index.web.tsx'] } }] }));
  return { folder, write };
}

test('what the build looks at is taken from the export, and the source map does not stay in it', async () => {
  const { folder, write } = exportOf('run();');
  write('_expo/static/css/sign-in-0123456789abcdef0123456789abcdef.css', '.a{top:0}');
  expect(await takeScript(folder)).toEqual({ code: 'run();', files: ['/index.web.tsx'] });
  expect(takeSheets(folder)).toEqual([{ name: 'sign-in.css', css: '.a{top:0}' }]);
  expect(readdirSync(join(folder, SCRIPT, '..'))).toEqual(['index-0123abcd.js']);
  expect(readFileSync(join(folder, SCRIPT), 'utf8')).toBe('run();');
  rmSync(folder, { recursive: true });
});

test('files that do the same are in the same letters, and do what they did', async () => {
  const files = ['function(a,b){return a.wide+b.wide+"\\u2013"}', 'function(q,z){return q.wide+z.wide+"\\u2013"}'];
  const { folder } = exportOf(`var made=[];made.push(${files[0]});made.push(${files[1]});`);
  const { code } = await takeScript(folder);
  // What stands outside of every file keeps its name, and a dash is written so that no server can get it wrong.
  const [, one, two] = /^var made=\[\];made\.push\((.+)\);made\.push\((.+)\);$/.exec(code)!;
  expect(one).toBe(two);
  expect(one).toContain('\\u2013');
  expect(new Function(`return ${one}`)()({ wide: 1 }, { wide: 2 })).toBe('3\u2013');
  rmSync(folder, { recursive: true });
});
