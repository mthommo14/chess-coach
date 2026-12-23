// The files the site serves as they are, checked against what the code expects of them.
/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { KEY, PIECE_SETS } from './appearance';
import { LEVELS } from './engine/levels';
import { ENGINE_URL } from './engine/engine';

const app = join(__dirname, '../../..');
const read = (...path: string[]) => readFileSync(join(app, ...path), 'utf8');

test("the browser's Stockfish is the version the games are analysed with", () => {
  const { stockfish } = JSON.parse(read('../engine/package.json')).dependencies;
  expect(ENGINE_URL).toBe(`/engine/${stockfish}/stockfish-19-lite-single.js`);
  for (const file of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm', 'COPYING.txt']) {
    expect(existsSync(join(app, 'public/engine', stockfish, file))).toBe(true);
  }
});

test('the steps of strength are the ones the engine measured', () => {
  const table = /^LEVELS = (\{.*\})$/m.exec(read('../engine/src/chess_coach/play.py'))![1]!;
  const steps = [...table.matchAll(/(\d+): \((\d+), (\d+)\)/g)].map(([, level, skill, depth]) => [level, { skill: Number(skill), depth: Number(depth) }]);
  expect(LEVELS).toEqual(Object.fromEntries(steps));
});

test('every piece set has all twelve pieces, and the licence of who drew it', () => {
  for (const set of PIECE_SETS.filter((one) => one !== 'classic')) {
    for (const side of 'wb') for (const piece of 'KQRBNP') expect(read('public/pieces', set, `${side}${piece}.svg`)).toMatch(/<svg/);
    expect(existsSync(join(app, 'public/pieces', set, set === 'flat' ? 'README.md' : 'LICENSE.txt'))).toBe(true);
  }
});

test('the page has its ground before the app has loaded', () => {
  expect(read('public/index.html')).toContain(KEY);
});

test('the About page has every notice (npm run about)', () => {
  const about = read('public/about.html').replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  const paragraphs = read('THIRD_PARTY_NOTICES.md').split('\n').filter((line) => /^[A-Z][^`(*[]{30,}$/.test(line));
  expect(paragraphs.length).toBeGreaterThan(30);
  for (const line of paragraphs) expect(about).toContain(line);
});
