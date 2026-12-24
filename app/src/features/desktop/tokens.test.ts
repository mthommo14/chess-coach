// Every colour of the page is checked for what is written or drawn with it: on all four tables in both themes, on each
// thing the words can stand on, and on the wood of every thread. And no part names a colour, a size or a time that is not
// there.
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { TABLES } from './appearance';
import { THREAD_COLORS } from './threads';

const css = readFileSync(join(__dirname, 'styles/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

type Tokens = Readonly<Record<string, string>>;
/** What the rule with this selector says, by name. */
const rule = (selector: string): Tokens => {
  const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, selectors]) => selectors!.split(',').some((one) => one.trim() === selector));
  if (!found) throw new Error(`No ${selector} in tokens.css`);
  return Object.fromEntries([...found[2]!.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name!, value!]));
};
const valueOf = (tokens: Tokens, name: string): string => {
  const value = tokens[name];
  const other = value && /^var\(--([\w-]+)\)$/.exec(value)?.[1];
  if (other) return valueOf(tokens, other);
  if (!value || !/^#[0-9a-f]{6}$/.test(value)) throw new Error(`--${name} is no colour: ${value}`);
  return value;
};

const linear = (hex: string) =>
  [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
function luminance(hex: string): number {
  const [r, g, b] = linear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(one: string, other: string): number {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}
/** The pairs that cannot be told apart well enough: "ink-3 on press". */
const low = (tokens: Tokens, pairs: readonly (readonly [string, readonly string[]])[], least: number) =>
  pairs.flatMap(([front, grounds]) => grounds.filter((ground) => contrast(valueOf(tokens, front), valueOf(tokens, ground)) < least).map((ground) => `${front} on ${ground}`));

const STEPS = ['sheet', 'sunk', 'press'];
/** What is written on what, on whatever the words stand on. */
const TEXT: readonly (readonly [string, readonly string[]])[] = [
  ['ink', [...STEPS, 'raised', 'line', 'pen-2']],
  ['ink-2', [...STEPS, 'line', 'pen-2']],
  // On a table or on ebony the quiet words get stronger under the pointer, like everywhere: see .row:hover in parts.css.
  ['ink-3', ['sheet']],
  ['pen', ['sheet', 'sunk', 'pen-2']],
  // The move that is on the board, and the one of a few that is chosen.
  ['sheet', ['pen']],
  ['on-chosen', ['chosen']],
];
/** Those that are neither red nor green. */
const GRADES = ['brilliant', 'inaccuracy', 'mistake'];
/** And besides that on paper and on the copy. */
const WRITTEN: readonly (readonly [string, readonly string[]])[] = [
  ['ink-3', ['sunk', 'pen-2']],
  ['red', ['sheet', 'sunk']],
  ['ok', ['sheet', 'sunk']],
  // The move on the board stands on the colour of its grade.
  ['sheet', ['red', 'mistake']],
  ...GRADES.map((grade) => [grade, ['sheet', 'sunk']] as const),
];

describe.each(['light', 'dark'])('%s', (theme) => {
  const shared = { ...rule(':root'), ...rule(`[data-theme='${theme}']`) };

  test.each(TABLES)('the table of %s', (table) => {
    const page = { ...shared, ...rule(`[data-theme='${theme}'][data-table='${table}']`) };
    expect(low(page, TEXT, 4.5)).toEqual([]);
    expect(low(page, [...WRITTEN, ['ink-3', ['press']], ['on-key', ['key']], ['red', ['red-2']], ['ok', ['ok-2']], ['focus', ['pen-2']]], 4.5)).toEqual([]);

    const copy = { ...page, ...rule("[data-ground='copy']") };
    expect(low(copy, [...TEXT, ...WRITTEN, ['on-key', ['key']]], 4.5)).toEqual([]);

    const ebony = { ...page, ...rule("[data-ground='ebony']") };
    expect(low(ebony, [...TEXT, ['ink-3', ['sunk']], ['red', ['sheet']], ['ok', ['sheet']], ...GRADES.map((grade) => [grade, ['sheet']] as const), ['on-key', ['key']]], 4.5)).toEqual([]);

    const top = { ...page, ...rule("[data-ground='table']") };
    expect(low(top, [...TEXT, ['ink', ['table-hi', 'table-lo']], ['red', ['sheet', 'table-hi']], ['ok', ['sheet', 'table-hi']], ['ink-3', ['table-hi', 'table-lo']]], 4.5)).toEqual([]);
    // Lines that say something: the ring of the focus, and what is switched off.
    expect(low(top, [['focus', ['table', 'table-hi', 'table-lo']]], 3)).toEqual([]);
    for (const on of [page, copy, ebony]) expect(low(on, [['focus', STEPS], ['ink-3', STEPS]], 3)).toEqual([]);
  });

  test.each(['plain', ...THREAD_COLORS])('the wood of %s', (thread) => {
    const wood = { ...shared, ...rule(`[data-theme='${theme}'] [data-thread='${thread}']`) };
    expect(low(wood, [['on-lip', ['lip']], ['mark', ['sq-light', 'last-light']]], 4.5)).toEqual([]);
    // The two squares, and the last move on each of them.
    expect(contrast(valueOf(wood, 'sq-light'), valueOf(wood, 'sq-dark'))).toBeGreaterThan(2);
    expect(contrast(valueOf(wood, 'last-dark'), valueOf(wood, 'sq-dark'))).toBeGreaterThan(1.7);
    // An arrow is told from its white edge, whatever is under it.
    expect(['better', 'threat', 'look'].filter((tone) => contrast(valueOf(wood, tone), '#ffffff') < 4.5)).toEqual([]);
  });
});

// ---------- the eight woods, for every eye ----------

type Row = readonly [number, number, number];
/** What an eye without one kind of cone sees: Machado, Oliveira and Fernandes, 2009. */
const EYES: Readonly<Record<string, readonly [Row, Row, Row]>> = {
  usual: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  'without red': [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  'without green': [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  'without blue': [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
/** Where a colour is in OKLab, in which what looks as far apart is as far apart. */
function seen(hex: string, eye: readonly [Row, Row, Row]): Row {
  const light = linear(hex);
  const [r, g, b] = eye.map((row) => Math.max(0, row[0] * light[0] + row[1] * light[1] + row[2] * light[2])) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

test.each(Object.entries(EYES))('no two threads look alike to an eye %s', (_, eye) => {
  for (const name of ['sq-dark', 'lip']) {
    const colours = THREAD_COLORS.map((thread) => [thread, seen(valueOf(rule(`[data-theme='light'] [data-thread='${thread}']`), name), eye)] as const);
    const alike = colours.flatMap(([one, a], at) => colours.slice(at + 1).filter(([, b]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.035).map(([other]) => `${name}: ${one} and ${other}`));
    expect(alike).toEqual([]);
  }
});

// ---------- the names ----------

const files = (folder: string): readonly string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? files(join(folder, one.name)) : /\.(css|tsx?)$/.test(one.name) && !/\.test\./.test(one.name) ? [join(folder, one.name)] : []));
const SOURCES = [...files(__dirname), ...files(join(__dirname, '../signin'))].map((path) => ({ path: path.slice(__dirname.length + 1), text: readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') }));
const TOKENS = new Set([...css.matchAll(/--([\w-]+):/g)].map(([, name]) => name!));
/** What a sheet or a script gives a value itself, such as the side of the board. */
const own = (text: string) => [...text.matchAll(/--([\w-]+)(?:'(?: as string)?\]?)?\s*[:,]/g)].map(([, name]) => name!);

test('nothing names a colour, a size or a time that is not there', () => {
  const given = new Set([...TOKENS, ...SOURCES.flatMap(({ text }) => own(text.replace(/var\([^()]*\)/g, '')))]);
  // With something after the comma it may be missing: it is there only now and then.
  const missing = SOURCES.flatMap(({ path, text }) => [...text.matchAll(/var\(--([\w-]+)\)|\('--([\w-]+)'\)/g)].map(([, one, other]) => one ?? other!).filter((name) => !given.has(name)).map((name) => `${path}: --${name}`));
  expect(missing).toEqual([]);
});

test('only tokens.css gives them their values', () => {
  const twice = SOURCES.filter(({ path }) => path.endsWith('.css') && !path.endsWith('tokens.css')).flatMap(({ path, text }) => own(text.replace(/var\([^()]*\)/g, '')).filter((name) => TOKENS.has(name)).map((name) => `${path}: --${name}`));
  expect(twice).toEqual([]);
});
