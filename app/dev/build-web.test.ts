/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { JSDOM } from 'jsdom';

import { withScriptFirst } from './build-web';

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
