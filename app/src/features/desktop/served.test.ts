// The files the site serves as they are, checked against what the code expects of them.
/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { JSDOM } from 'jsdom';

import shared from '../../../../docs/shared.json';

import { DEFAULT_APPEARANCE, KEY, PIECE_SETS } from './appearance';
import { ENGINE_URL } from './engine/engine';
import { FEELING, MATE, NOTICEABLE, OPPONENTS, SOONER, stepOf } from './engine/steps';
import type { Scheme } from './scheme';
import { THREAD_COLORS } from './threads';

const app = join(__dirname, '../../..');
const read = (...path: string[]) => readFileSync(join(app, ...path), 'utf8');

/** The page as a browser opens it, with the theme the player chose kept in it, on a computer that has its own. */
function opened(chosen: Scheme | null, computer: Scheme) {
  return new JSDOM(read('public/index.html'), {
    url: 'http://localhost/',
    runScripts: 'dangerously',
    beforeParse(window) {
      window.localStorage.setItem(KEY, JSON.stringify({ ...DEFAULT_APPEARANCE, theme: chosen }));
      Object.assign(window, { matchMedia: () => ({ matches: computer === 'dark' }) });
    },
  }).window;
}

test("the browser's Stockfish is the version the games are analysed with", () => {
  const { stockfish } = JSON.parse(read('../engine/package.json')).dependencies;
  expect(ENGINE_URL).toBe(`/engine/${stockfish}/stockfish-19-lite-single.js`);
  for (const file of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm', 'COPYING.txt']) {
    expect(existsSync(join(app, 'public/engine', stockfish, file))).toBe(true);
  }
});

test('a beginner among the steps is worth the same here and on the server', () => {
  expect({ FEELING, MATE, NOTICEABLE, SOONER }).toEqual(shared.beginner);
  // Every step that has a name of its own is one the server sends, and so is the one for whom nothing is measured.
  for (const { value } of OPPONENTS) if (value !== 'near') expect(stepOf(value, shared.steps, null)?.step).toBe(value);
  expect(stepOf('near', shared.steps, { level: null })).not.toBeNull();
});

test('every piece set has all twelve pieces, and the licence of who drew it', () => {
  for (const set of PIECE_SETS.filter((one) => one !== 'classic')) {
    for (const side of 'wb') for (const piece of 'KQRBNP') expect(read('public/pieces', set, `${side}${piece}.svg`)).toMatch(/<svg/);
    expect(existsSync(join(app, 'public/pieces', set, set === 'flat' ? 'README.md' : 'LICENSE.txt'))).toBe(true);
  }
});

test('the page has its ground before the app has loaded', () => {
  const cases: readonly (readonly [Scheme | null, Scheme, Scheme])[] = [['light', 'dark', 'light'], ['dark', 'light', 'dark'], [null, 'dark', 'dark'], [null, 'light', 'light']];
  for (const [chosen, computer, scheme] of cases) {
    const page = opened(chosen, computer);
    const root = page.document.documentElement;
    const ground = page.getComputedStyle(root).backgroundColor;
    const bar = page.document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content;
    // Then the app loads: it brings its colours, and gives the page the theme and the first thread (page.ts).
    page.document.head.appendChild(page.document.createElement('style')).textContent = read('src/features/desktop/styles/tokens.css');
    root.dataset.theme = scheme;
    root.dataset.thread = THREAD_COLORS[0];
    const room = page.getComputedStyle(root).getPropertyValue('--room');
    expect(room).toMatch(/^#[0-9a-f]{6}$/);
    const swatch = page.document.createElement('i');
    swatch.style.backgroundColor = room;
    expect([chosen, computer, ground, bar]).toEqual([chosen, computer, swatch.style.backgroundColor, room]);
  }
});

test('every file that a page or a style asks for is there', () => {
  const texts = [read('public/index.html'), read('public/about.html'), read('src/features/desktop/styles/tokens.css')];
  const files = texts.flatMap((text) => [...text.matchAll(/["'(](\/[\w/-]+\.(?:woff2|svg|png))["')]/g)].map(([, file]) => file!));
  expect(files).toContain('/fonts/schibsted-grotesk.woff2');
  for (const file of files) expect([file, existsSync(join(app, 'public', file))]).toEqual([file, true]);
  expect(existsSync(join(app, 'public/fonts/schibsted-grotesk-OFL.txt'))).toBe(true);
});

test('the About page has every notice (npm run about)', () => {
  const about = read('public/about.html').replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  const paragraphs = read('THIRD_PARTY_NOTICES.md').split('\n').filter((line) => /^[A-Z][^`(*[]{30,}$/.test(line));
  expect(paragraphs.length).toBeGreaterThan(30);
  for (const line of paragraphs) expect(about).toContain(line);
});
