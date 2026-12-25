import { squareToCell } from '@/features/board/geometry';

import { HALF_WAITS, readInk, type Before, type Ink, type Point, type Shape } from './ink';

/** The same hand every time: a number between -1 and 1 after another. */
function hand(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return (state / 2147483648) * 2 - 1;
  };
}

const mid = (square: string): Point => {
  const { col, row } = squareToCell(square, 'white');
  return { x: col + 0.5, y: row + 0.5 };
};
const beside = ({ x, y }: Point, dx: number, dy: number): Point => ({ x: x + dx, y: y + dy });

interface How {
  /** How far the hand shakes from point to point, and how far the whole line bends. */
  readonly shakes?: number;
  readonly bends?: number;
  readonly points?: number;
  readonly seed?: number;
}

/** Along these corners, as a hand draws them. */
function along(corners: readonly Point[], { shakes = 0.03, bends = 0, points = 30, seed = 1 }: How = {}): Point[] {
  const shake = hand(seed);
  const out: Point[] = [];
  corners.slice(1).forEach((b, index) => {
    const a = corners[index]!;
    for (let i = index === 0 ? 0 : 1; i <= points; i++) {
      const t = i / points;
      const bow = bends * Math.sin(Math.PI * t);
      out.push({ x: a.x + (b.x - a.x) * t - (b.y - a.y) * bow + shakes * shake(), y: a.y + (b.y - a.y) * t + (b.x - a.x) * bow + shakes * shake() });
    }
  });
  return out;
}

/** Round a middle, a little further than once when `turns` is more than 1. */
function round({ x, y }: Point, wide: number, high: number, { shakes = 0.03, points = 40, seed = 1, turns = 1, from = 0 }: How & { readonly turns?: number; readonly from?: number } = {}): Point[] {
  const shake = hand(seed);
  return Array.from({ length: points + 1 }, (_, i) => {
    const angle = from + (i / points) * turns * 2 * Math.PI;
    return { x: x + wide * Math.cos(angle) + shakes * shake(), y: y + high * Math.sin(angle) + shakes * shake() };
  });
}

const ink = (points: readonly Point[], began = 0, takes = 300): Ink => ({ points, began, ended: began + takes });
const read = (points: readonly Point[], goes?: (from: string, to: string) => boolean) => readInk(ink(points), null, 'white', goes);

/** One line after another, `after` milliseconds between them. */
function all(lines: readonly (readonly Point[])[], after = 200): readonly (Shape | null)[] {
  let before: Before | null = null;
  return lines.map((points, index) => {
    const one = ink(points, index * (300 + after));
    const shape = readInk(one, before, 'white');
    before = { ink: one, shape };
    return shape;
  });
}
const arrow = (from: string, to: string) => expect.objectContaining({ kind: 'arrow', from, to });

const FILES = [...'abcdefgh'];
const SQUARES = FILES.flatMap((file) => [1, 2, 3, 4, 5, 6, 7, 8].map((rank) => `${file}${rank}`));

test('a line from square to square is an arrow, whichever two they are, however the hand shakes and wherever in them it begins and ends', () => {
  const shake = hand(7);
  for (const from of SQUARES) {
    for (const to of SQUARES) {
      if (from === to) continue;
      const ends = [beside(mid(from), 0.27 * shake(), 0.27 * shake()), beside(mid(to), 0.27 * shake(), 0.27 * shake())];
      const line = along(ends, { shakes: 0.05, bends: 0.12 * shake(), seed: 1 + SQUARES.indexOf(from) * 64 + SQUARES.indexOf(to) });
      expect([from, to, read(line)]).toEqual([from, to, arrow(from, to)]);
    }
  }
});

test('a line that a fast hand drew has only a few points, and one that a slow hand drew has hundreds', () => {
  expect(read([mid('d1'), beside(mid('f3'), 0.1, 0.2), mid('h5')])).toEqual(arrow('d1', 'h5'));
  expect(read([mid('g1'), mid('f3')])).toEqual(arrow('g1', 'f3'));
  expect(read(along([mid('d1'), mid('h5')], { points: 600, shakes: 0.04 }))).toEqual(arrow('d1', 'h5'));
});

test('a knight’s arrow may go round the corner, either way', () => {
  expect(read(along([mid('g1'), mid('g3'), mid('f3')]))).toEqual(arrow('g1', 'f3'));
  expect(read(along([mid('g1'), mid('f1'), mid('f3')]))).toEqual(arrow('g1', 'f3'));
  expect(read(along([mid('b1'), mid('d1'), mid('d2')]))).toEqual(arrow('b1', 'd2'));
});

test('a long arrow may be drawn as a bow', () => {
  expect(read(along([mid('a1'), mid('h1')], { bends: 0.25 }))).toEqual(arrow('a1', 'h1'));
});

test('the point of an arrow can be drawn with it, in one go or in several, and the arrow stays the same', () => {
  const [from, to] = [mid('f1'), mid('c4')];
  const [one, other] = [beside(to, 0.45, 0.1), beside(to, 0, 0.5)];
  expect(read(along([from, to, one, to, other]))).toEqual(arrow('f1', 'c4'));
  expect(read(along([from, to, one]))).toEqual(arrow('f1', 'c4'));
  expect(all([along([from, to]), along([one, to, other])]).map((shape) => shape?.kind)).toEqual(['arrow', 'point']);
  expect(all([along([from, to]), along([to, one]), along([to, other])]).map((shape) => shape?.kind)).toEqual(['arrow', 'point', 'point']);
});

test('the next arrow of a plan begins where the last one ended', () => {
  expect(all([along([mid('f3'), mid('e5')]), along([mid('e5'), mid('e6')]), along([mid('e6'), mid('f7')])])).toEqual([arrow('f3', 'e5'), arrow('e5', 'e6'), arrow('e6', 'f7')]);
});

test('a loop marks the square that it goes round, on every square, also at the edge of the board', () => {
  SQUARES.forEach((square, index) => {
    expect([square, read(round(mid(square), 0.55, 0.5, { seed: index + 1, shakes: 0.05, from: index }))]).toEqual([square, { kind: 'loop', squares: [square] }]);
    // Drawn small and not in the middle, and large and further than once round.
    expect(read(round(beside(mid(square), 0.12, -0.1), 0.25, 0.28, { seed: index + 1, from: index }))).toEqual({ kind: 'loop', squares: [square] });
    expect(read(round(mid(square), 0.66, 0.62, { seed: index + 1, turns: 1.2, from: index }))).toEqual({ kind: 'loop', squares: [square] });
  });
});

test('a loop round several squares marks each of them', () => {
  const marked = (points: readonly Point[]) => {
    const shape = read(points);
    return shape?.kind === 'loop' ? [...shape.squares].sort() : shape;
  };
  expect(marked(round(mid('g7'), 1.6, 0.6))).toEqual(['f7', 'g7', 'h7']);
  // As tight as the two of them allow.
  expect(marked(round(beside(mid('d4'), 0.5, 0), 0.85, 0.33))).toEqual(['d4', 'e4']);
  expect(marked(round(beside(mid('d4'), 0.5, -0.5), 1.15, 1.1))).toEqual(['d4', 'd5', 'e4', 'e5']);
  expect(marked(round(beside(mid('d4'), 0.5, 0), 1.15, 0.7, { turns: 0.93 }))).toEqual(['d4', 'e4']);
});

test('a loop that was drawn fast has corners, and is still one', () => {
  expect(read(round(mid('e4'), 0.5, 0.5, { points: 6, shakes: 0 }))).toEqual({ kind: 'loop', squares: ['e4'] });
});

test('two short lines across each other are a cross on that square, however long the ends are', () => {
  const shake = hand(3);
  SQUARES.forEach((square, index) => {
    for (const r of [0.22, 0.35, 0.5, 0.6]) {
      const at = beside(mid(square), 0.1 * shake(), 0.1 * shake());
      const lines = [
        along([beside(at, -r, -r * 0.9), beside(at, r, r)], { seed: index + 1 }),
        along([beside(at, r, -r), beside(at, -r * 0.9, r)], { seed: index + 2 }),
      ];
      const read = all(lines);
      expect([square, r, read[1]]).toEqual([square, r, { kind: 'cross', square, before: true }]);
      expect(read[0]?.kind).toBe('half');
    }
  });
});

test('a cross in one go, that comes back over itself, is one as well', () => {
  const at = mid('d5');
  expect(read(along([beside(at, -0.4, -0.4), beside(at, 0.4, 0.4), beside(at, 0.45, -0.3), beside(at, -0.4, 0.4)]))).toEqual({ kind: 'cross', square: 'd5', before: false });
});

test('half a cross waits for the other half, and not for ever', () => {
  const at = mid('d5');
  const lines = [along([beside(at, -0.4, -0.4), beside(at, 0.4, 0.4)]), along([beside(at, 0.4, -0.4), beside(at, -0.4, 0.4)])];
  expect(all(lines, HALF_WAITS + 10).map((shape) => shape?.kind)).toEqual(['half', 'half']);
});

test('two arrows across each other are no cross', () => {
  expect(all([along([mid('d5'), mid('e4')]), along([mid('e5'), mid('d4')])])).toEqual([arrow('d5', 'e4'), arrow('e5', 'd4')]);
  expect(all([along([mid('c5'), mid('e3')]), along([mid('e5'), mid('c3')])])).toEqual([arrow('c5', 'e3'), arrow('e5', 'c3')]);
  expect(all([along([mid('d5'), mid('d3')]), along([mid('c4'), mid('e4')])])).toEqual([arrow('d5', 'd3'), arrow('c4', 'e4')]);
});

test('a cross on the square where an arrow ends is a cross', () => {
  const at = mid('e5');
  const lines = [along([mid('f3'), at]), along([beside(at, -0.4, -0.4), beside(at, 0.4, 0.4)]), along([beside(at, 0.4, -0.4), beside(at, -0.4, 0.4)])];
  expect(all(lines).at(-1)).toEqual({ kind: 'cross', square: 'e5', before: true });
});

test('a line that ends just beside a square means the one that a piece can go to', () => {
  const goes = (from: string, to: string) => from === 'g1' && to === 'f3';
  const line = along([beside(mid('g1'), 0.05, 0.1), beside(mid('f3'), -0.62, 0.1)], { shakes: 0 });
  expect(read(line)).toEqual(arrow('g1', 'e3'));
  expect(read(line, goes)).toEqual(arrow('g1', 'f3'));
  // Well inside another it means that one.
  expect(read(along([mid('g1'), mid('e3')]), goes)).toEqual(arrow('g1', 'e3'));
});

test('what nobody can read is nothing', () => {
  const [a, b] = [mid('c3'), mid('f6')];
  expect(read([a])).toBeNull();
  expect(read(along([a, beside(a, 0.2, 0.1)]))).toBeNull();
  // Within one square, over a corner by a hair, to and fro, a zigzag, and off the board.
  expect(read(along([beside(a, -0.4, 0), beside(a, 0.4, 0)]))).toBeNull();
  expect(read(along([beside(a, 0.4, 0.4), beside(a, 0.6, 0.6)]))).toBeNull();
  expect(read(along([a, b, a]))).toBeNull();
  expect(read(along([mid('a3'), mid('c6'), mid('d3'), mid('f6'), mid('g3')]))).toBeNull();
  expect(read(along([mid('g4'), beside(mid('h4'), 1.5, 0)]))).toBeNull();
});

test('on a board seen from Black’s side the same lines mean the other squares', () => {
  expect(readInk(ink(along([mid('d1'), mid('h5')])), null, 'black')).toEqual(arrow('e8', 'a4'));
  expect(readInk(ink(round(mid('a1'), 0.5, 0.5)), null, 'black')).toEqual({ kind: 'loop', squares: ['h8'] });
});
