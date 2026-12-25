import { planOf } from '../../geometry';
import { HOME, isHome, left, seenAt, wayFrom } from './way';

const at = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

test('a board is seen at first exactly where it was, and as large', () => {
  const [was, now] = [at(200, 44, 760, 778), at(40, 100, 380, 398)];
  const way = wayFrom(was, now, true);
  expect(way).toEqual({ x: 160, y: -56, s: 2 });
  expect(seenAt(now, way, true)).toMatchObject({ x: 200, y: 44, w: 760 });
});

test('a sheet has its new size at once, and an edge that stays where it is does not move', () => {
  // Its left edge is pulled and its right one stays.
  expect(wayFrom(at(1020, 44, 400, 836), at(900, 44, 520, 836), false)).toEqual(HOME);
  // The scoresheet over it becomes higher, and its lower edge stays.
  expect(wayFrom(at(1020, 380, 400, 500), at(1020, 480, 400, 400), false)).toEqual(HOME);
  // Both edges find another place: it goes by the one that is nearer.
  expect(wayFrom(at(100, 44, 200, 700), at(160, 44, 180, 700), false)).toEqual({ x: -40, y: 0, s: 1 });
  expect(seenAt(at(160, 44, 180, 700), { x: -40, y: 0, s: 1 }, false)).toEqual(at(120, 44, 180, 700));
});

test('a sheet that goes from the side to under two boards is seen at first exactly where it was, and as large', () => {
  const [one, two] = [planOf({ width: 1440, height: 900 }), planOf({ width: 1440, height: 900 }, { two: 'r' })];
  const [side, under] = [one.things.score!, two.things.score!];
  for (const [was, now] of [[side, under], [under, side]] as const) {
    const way = wayFrom(was, now, false);
    const seen = seenAt(now, way, false);
    for (const edge of ['x', 'y', 'w', 'h'] as const) expect(seen[edge]).toBeCloseTo(was[edge]);
    expect(seenAt(now, left(way, 1), false)).toEqual(at(now.x, now.y, now.w, now.h));
    expect(isHome(left(way, 0.9))).toBe(false);
    expect(isHome(left(way, 1))).toBe(true);
  }
  // The talk is as high beside two boards as beside one, and has nowhere to go but to make up for a pixel.
  const talk = wayFrom(one.things.talk!, two.things.talk!, false);
  expect([Math.abs(talk.x) <= 1, talk.y, talk.ground]).toEqual([true, 0, undefined]);
});

test('the sheet of a phone goes up and down by its upper edge, because the lower one is always at the foot of the window', () => {
  const [low, high] = [planOf({ width: 390, height: 844 }).things.talk!, planOf({ width: 390, height: 844 }, { page: null, up: true }).things.talk!];
  expect(low.y + low.h).toBe(high.y + high.h);
  expect(wayFrom(low, high, false)).toEqual({ x: 0, y: low.y - high.y, s: 1 });
  expect(wayFrom(high, low, false)).toEqual({ x: 0, y: high.y - low.y, s: 1 });
});

test('what is left of a way becomes less until it is home', () => {
  const way = { x: 100, y: -40, s: 1.5 };
  expect(left(way, 0)).toEqual(way);
  expect(left(way, 0.5)).toEqual({ x: 50, y: -20, s: 1.25 });
  expect(isHome(left(way, 0.5))).toBe(false);
  expect(isHome(left(way, 1))).toBe(true);
  // Nobody sees a third of a pixel, and nothing has to move for it.
  expect(isHome({ x: 0.3, y: 0, s: 1 })).toBe(true);
});
