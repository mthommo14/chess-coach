import { holdOf, PILL } from '../../geometry';
import type { HungThread } from '../../store/hanging';
import { HEAD, lookFor, spreadOf, stepTo, type Spot, type Spread } from './all';
import { LIP } from './edge';

/** Threads with so many boards each: `t0` has `t0-0` and `t0-1`. */
const threads = (...counts: readonly number[]) => counts.map((count, at) => ({ id: `t${at}`, boards: Array.from({ length: count }, (_, index) => ({ id: `t${at}-${index}` })) }));
const spread = (width: number, height: number, counts: readonly number[], large: string | null = 't0'): Spread => {
  const frame = { width, height };
  return spreadOf({ frame, hold: holdOf(frame), threads: threads(...counts), large });
};
const of = ({ spots }: Spread, thread: string) => spots.filter((spot) => spot.thread === thread);
const isOver = (a: Spot, b: Spot) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.w + LIP && b.y < a.y + a.w + LIP;

test('the open thread is at the head with its boards large, and the others are in sight beside it and under it', () => {
  const plan = spread(1440, 900, [3, 1, 1, 2, 1, 1]);
  expect(of(plan, 't0').map(({ x, w }) => [x, w])).toEqual([[60, 360], [444, 360], [828, 360]]);
  // One column is left beside three of them, and two threads are over each other in it.
  expect(['t1', 't2'].map((id) => of(plan, id)[0]!.x)).toEqual([1212, 1212]);
  const under = ['t3', 't4', 't5'].flatMap((id) => of(plan, id));
  expect(under.map(({ x }) => x)).toEqual([60, 252, 444, 636]);
  expect(under[0]!.w).toBe(168);
  expect(under[0]!.y + under[0]!.w + LIP).toBeLessThan(900 - 12 - PILL);
});

test('a thread that has no room beside the large boards is under them, and so is every one after it', () => {
  const plan = spread(1440, 900, [1, 6, 1, 1]);
  const [large] = of(plan, 't0');
  expect(plan.spots.slice(1).every(({ y }) => y > large!.y + large!.w)).toBe(true);
  expect(of(plan, 't2')[0]!.y).toBe(of(plan, 't1')[0]!.y);
});

test('its boards are like the others where large ones would leave none of those in sight, and while something is looked for', () => {
  expect(of(spread(1440, 900, [5, 1]), 't0')[0]!.w).toBe(168);
  expect(of(spread(1440, 640, [1, 1]), 't0')[0]!.w).toBe(168);
  expect(of(spread(390, 844, [1, 1]), 't0')[0]!.w).toBe(168);
  expect(of(spread(1440, 900, [3, 1], null), 't0')[0]!.w).toBe(168);
});

test('the name of the open thread has the whole row where nothing lies beside it, as on a phone', () => {
  const { groups } = spread(390, 844, [1, 1]);
  expect(groups.map(({ head }) => head.w)).toEqual([352, 168]);
  expect(spread(1440, 900, [1, 1]).groups[0]!.head.w).toBe(360);
});

test('the boards of a thread stay together, and a thread with more than a row begins one', () => {
  const plan = spread(1440, 900, [1, 3, 3, 2, 9, 1], null);
  const rows = (thread: string) => new Set(of(plan, thread).map(({ y }) => y)).size;
  expect(['t1', 't2', 't3', 't4'].map(rows)).toEqual([1, 1, 1, 2]);
  expect(of(plan, 't4')[0]!.x).toBe(60);
  // The next begins a row of its own, because its name would stand over nothing.
  expect(of(plan, 't5')[0]!.y).toBeGreaterThan(of(plan, 't4').at(-1)!.y);
});

test('two stand beside each other on a phone, and more on one that lies on its side', () => {
  const row = (width: number, height: number) => of(spread(width, height, [9]), 't0').filter(({ y }, _, all) => y === all[0]!.y).length;
  expect([row(320, 568), row(390, 844), row(844, 390), row(820, 1180)]).toEqual([2, 2, 5, 5]);
});

test('nothing lies over another, over an edge or on half a pixel, and every name stands on its boards', () => {
  const wrong: string[] = [];
  for (let width = 320; width <= 2600; width += 60) {
    for (const height of [390, 640, 900, 1400]) {
      for (const counts of [[1], [2, 1, 1], [3, 1, 4, 1, 5, 9, 2, 6], Array.from({ length: 200 }, (_, at) => 1 + (at % 4))]) {
        const plan = spread(width, height, counts);
        const at = `${width}x${height}, ${counts.length} threads`;
        if (plan.spots.length !== counts.reduce((sum, count) => sum + count)) wrong.push(`${at}: one is missing`);
        for (const [index, spot] of plan.spots.entries()) {
          if (spot.x < 16 || spot.x + spot.w > width - 16) wrong.push(`${at}: ${spot.id} is over the edge`);
          if (spot.w % 8 !== 0 || spot.x % 1 !== 0 || spot.y % 1 !== 0) wrong.push(`${at}: ${spot.id} is on half a pixel`);
          // They come in rows, so no other can be over it than one of those near it.
          if (plan.spots.slice(index + 1, index + 20).some((other) => isOver(spot, other))) wrong.push(`${at}: another lies over ${spot.id}`);
        }
        for (const { id, head, spots } of plan.groups) {
          const [first] = spots;
          if (head.x !== first!.x || head.y + HEAD >= first!.y || head.w < first!.w) wrong.push(`${at}: ${id} has its name elsewhere`);
        }
        const last = plan.spots.at(-1)!;
        if (plan.height < last.y + last.w + LIP + PILL) wrong.push(`${at}: the last one stays under the pill`);
      }
    }
  }
  expect(wrong).toEqual([]);
});

test('what the glass of a phone keeps stays free', () => {
  const frame = { width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } };
  const plan = spreadOf({ frame, hold: 'side', threads: threads(4, 1), large: 't0' });
  expect(Math.min(...plan.spots.map(({ x }) => x))).toBeGreaterThanOrEqual(47);
  const upright = spreadOf({ frame: { width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } }, hold: 'phone', threads: threads(1), large: 't0' });
  expect(upright.groups[0]!.head.y).toBe(59);
});

test('the arrow keys go to what is seen there, over the large boards too', () => {
  // The large one at the left with two rows of five beside it, then rows of seven, and three in the last.
  const { spots } = spread(1440, 900, [1, ...Array.from({ length: 10 + 7 + 3 }, () => 1)]);
  const go = (from: number, ...keys: readonly string[]) => keys.reduce((id, key) => stepTo(spots, id, key)!.id, `t${from}-0`);
  expect(go(0, 'ArrowRight')).toBe('t1-0');
  expect(go(0, 'ArrowDown')).toBe('t11-0');
  expect(go(12, 'ArrowUp')).toBe('t0-0');
  expect(go(13, 'ArrowUp')).toBe('t6-0');
  expect(go(6, 'ArrowUp')).toBe('t1-0');
  expect(go(1, 'ArrowUp')).toBe('t1-0');
  // Nothing is straight under the last of the row, so it is the nearest of the next one.
  expect(go(17, 'ArrowDown')).toBe('t20-0');
  expect([go(5, 'Home'), go(5, 'End'), go(20, 'ArrowRight'), go(0, 'ArrowLeft')]).toEqual(['t0-0', 't20-0', 't20-0', 't0-0']);
  expect(stepTo(spots, 't0-0', 'x')).toBeNull();
});

const hung = (id: string, title: string, names: readonly string[], about = 'Board'): HungThread => ({
  id,
  title,
  about,
  state: null,
  color: 'blue',
  hangs: 1,
  active: `${id}-0`,
  boards: names.map((name, index) => ({ id: `${id}-${index}`, name, about: '', state: null, fen: '', flip: false, last: null })),
});

test('what is typed finds a thread by its name, by one of its boards and by what it is about, the best first', () => {
  const all = [hung('a', 'Lost to example_friend', ['The game', 'A better try'], 'Najdorf'), hung('b', 'Scotch Game', ['The game', 'What if 7.Nb5']), hung('c', 'Najdorf', ['The game'])];
  const look = (typed: string) => {
    const { found, meant } = lookFor(all, typed);
    return [found.map(({ id }) => id).join(' '), meant];
  };
  expect(look('')).toEqual(['a b c', null]);
  expect(look('scot')).toEqual(['b', 'b-0']);
  expect(look('better')).toEqual(['a', 'a-1']);
  expect(look('najdorf')).toEqual(['c a', 'c-0']);
  expect(look('zebra')).toEqual(['', null]);
});
