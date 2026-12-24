// Every colour of the page is checked for what is written or drawn with it, for all eight threads and for none, in both
// themes.
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { THREAD_COLORS } from './threads';

const css = readFileSync(join(__dirname, 'styles/tokens.css'), 'utf8');
const colorsIn = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name!, value!]));
const blockOf = (selector: string) => {
  const from = css.indexOf(`${selector} {`);
  if (from < 0) throw new Error(`No ${selector} in tokens.css`);
  return css.slice(from, css.indexOf('}', from));
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(one: string, other: string): number {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const GROUNDS = ['room', 'sheet', 'raised', 'sunk', 'press', 'tint'];
/** What is written on what. Quiet text is never on `tint`. */
const TEXT: readonly (readonly [string, readonly string[]])[] = [
  ['ink', GROUNDS],
  ['ink-2', GROUNDS],
  ['ink-3', ['room', 'sheet', 'raised', 'sunk', 'press', 'line']],
  ['accent', ['room', 'sheet', 'raised']],
  ['on-accent', ['accent']],
  ['room', ['ink']],
  // The letters and numbers at the edge of the board.
  ['on-sq-dark', ['sq-dark']],
  ...['brilliant', 'good', 'inaccuracy', 'mistake', 'blunder'].map((grade) => [grade, ['sheet', 'room']] as const),
];
/** The names every thread has, and nobody forgot one. */
const NAMES = Object.keys(colorsIn(blockOf("[data-theme='light'] [data-thread='plain']")));

describe.each(['light', 'dark'])('%s', (theme) => {
  const base = colorsIn(blockOf(`[data-theme='${theme}']`));
  test.each(['plain', ...THREAD_COLORS])('%s', (thread) => {
    const own = colorsIn(blockOf(`[data-theme='${theme}'] [data-thread='${thread}']`));
    expect(Object.keys(own)).toEqual(NAMES);
    const all = { ...base, ...own };
    const low = (pairs: readonly (readonly [string, readonly string[]])[], least: number) =>
      pairs.flatMap(([front, grounds]) => grounds.filter((ground) => contrast(all[front]!, all[ground]!) < least).map((ground) => `${front} on ${ground}`));
    expect(low(TEXT, 4.5)).toEqual([]);
    // The last move is seen on every board. A dark olive square is nearest to its yellow.
    expect(contrast(all['last-dark']!, all['sq-dark']!)).toBeGreaterThan(thread === 'olive' ? 1.75 : 2);
    // An arrow is told from its white edge, whatever is under it.
    expect(['better', 'threat', 'look'].filter((tone) => contrast(all[tone]!, '#ffffff') < 4.5)).toEqual([]);
    // Lines that say something: the outline of a field, the ring of the focus.
    expect(low([['edge', ['room', 'sheet', 'raised', 'sunk']], ['accent', GROUNDS]], 3)).toEqual([]);
  });
});
