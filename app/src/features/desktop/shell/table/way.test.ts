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

test('a sheet that grows goes by its upper and its lower edge, each its own way, and comes from over the edge as high as it will be', () => {
  const [low, high] = [at(1020, 409, 400, 471), { ...at(1020, 44, 400, 836), grows: true as const }];
  // The scoresheet over it has gone: its lower edge stays, and the upper one goes up from where it was.
  const way = wayFrom(low, high, false);
  expect(way).toEqual({ x: 0, y: 365, s: 1, tall: -365 });
  expect(seenAt(high, way, false)).toEqual(low);
  expect(seenAt(high, left(way, 0.5), false)).toEqual(at(1020, 226.5, 400, 653.5));
  expect([isHome(left(way, 0.9)), isHome(left(way, 1))]).toEqual([false, true]);
  // The upper edge stays where only the lower one goes, and that is a way as well.
  expect(isHome(wayFrom(at(20, 44, 280, 351), { ...at(20, 44, 280, 778), grows: true }, false))).toBe(false);
  expect(wayFrom({ ...at(1480, 44, 400, 836), away: true }, { ...at(1020, 409, 400, 471), grows: true }, false)).toEqual({ x: 460, y: 0, s: 1 });
});

test('the sheets of a table grow, and nothing does in a hand, where a keyboard comes', () => {
  const grows = (width: number, height: number, lying = {}) => Object.entries(planOf({ width, height }, lying).things).flatMap(([name, place]) => (place?.grows ? [name] : []));
  expect(grows(1180, 900)).toEqual(['talk', 'score']);
  expect([grows(390, 844), grows(390, 844, { up: true }), grows(844, 390), grows(844, 390, { typing: 200 }), grows(820, 1180)].flat()).toEqual([]);
});

test('the edge between two sheets has no ground that crosses the board when they lie beside it', () => {
  const [over, beside] = [planOf({ width: 1180, height: 900 }), planOf({ width: 1440, height: 900 })].map(({ things }) => things.gripScore!);
  expect([over!.w > over!.h, beside!.w > beside!.h]).toEqual([true, false]);
  for (const [was, now] of [[over!, beside!], [beside!, over!]] as const) expect(wayFrom(was, now, false).ground).toBeUndefined();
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
