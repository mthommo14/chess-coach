import { planOf, SCORE, TALK, UNMOVED, type Moved } from '../../geometry';
import { carried, isFlat, isOverTheEdge, pulled, sideOf, toggled, untouched } from './moving';

const FRAME = { width: 1440, height: 900 };
const plan = (moved: Moved = UNMOVED) => planOf(FRAME, {}, moved);
const width = (moved: Moved, name: 'talk' | 'score') => plan(moved).things[name]!.w;
const pull = (name: 'talk' | 'score', x: number, y: number, moved: Moved, frame = FRAME) => pulled(name, { x, y }, planOf(frame, {}, moved), moved, (next) => planOf(frame, {}, next));

test('an edge that is pulled away from its sheet makes it wider, on both sides', () => {
  const talk = width(UNMOVED, 'talk');
  expect(pull('talk', -60, 5, UNMOVED)).toEqual({ gone: false, moved: { ...UNMOVED, talk: { ...UNMOVED.talk, w: talk + 60 } } });
  const score = width(UNMOVED, 'score');
  expect(pull('score', 30, 0, UNMOVED).moved.score.w).toBe(score + 30);
  const left: Moved = { ...UNMOVED, talk: { ...UNMOVED.talk, side: 'l' }, score: { ...UNMOVED.score, side: 'r' } };
  expect(pull('talk', 60, 0, left).moved.talk.w).toBe(width(left, 'talk') + 60);
});

test('the edge is where the hand is, also where everything stands in the middle of a wide window', () => {
  const wide = { width: 2560, height: 1080 };
  const alone: Moved = { ...UNMOVED, score: { ...UNMOVED.score, open: false }, list: { open: false, w: null } };
  const before = planOf(wide, {}, alone).things.talk!;
  for (const by of [-90, -31, 12, 60]) {
    const { moved } = pull('talk', by, 0, alone, wide);
    expect(Math.abs(planOf(wide, {}, moved).things.talk!.x - before.x - by)).toBeLessThanOrEqual(1);
  }
});

test('a sheet keeps its least and its most, and goes when it is pulled far past the least', () => {
  // The board has 400 at least, and the scoresheet its place.
  expect(width(pull('talk', -2000, 0, UNMOVED).moved, 'talk')).toBe(TALK.most);
  const at = (w: number) => pull('talk', width(UNMOVED, 'talk') - w, 0, UNMOVED);
  expect(at(TALK.least - 40)).toMatchObject({ gone: false, moved: { talk: { w: TALK.least } } });
  // It comes back as wide as is best, and not as narrow as it was when it went.
  expect(at(TALK.least * 0.5)).toMatchObject({ gone: true, moved: { talk: { w: null } } });
});

test('between two sheets on one side the edge goes up and down', () => {
  const both: Moved = { ...UNMOVED, score: { ...UNMOVED.score, side: 'r' } };
  const before = plan(both);
  expect(isFlat('score', before)).toBe(true);
  expect(sideOf('score', before, both)).toBe('r');
  const high = before.things.score!.h;
  expect(pull('score', 0, 40, both).moved.score.h).toBe(high + 40);
  expect(pull('score', 0, -4000, both).moved.score.h).toBe(SCORE.low);
  // Under the talk it grows upwards.
  const under: Moved = { ...both, first: 'talk' };
  expect(pull('score', 0, -40, under).moved.score.h).toBe(plan(under).things.score!.h + 40);
});

test('two presses put an edge back to its best place', () => {
  const wide: Moved = { ...UNMOVED, talk: { ...UNMOVED.talk, w: 600 } };
  expect(untouched('talk', plan(wide), wide)).toEqual(UNMOVED);
});

test('a sheet that is carried belongs to the side it is over, and the talk sends the scoresheet across', () => {
  const at = (name: 'talk' | 'score', x: number, y = 200, moved = UNMOVED) => carried(name, { x, y }, 620, plan(moved), moved);
  expect(at('talk', 1200)).toEqual(UNMOVED);
  expect(at('talk', 300)).toMatchObject({ talk: { side: 'l' }, score: { side: 'r' } });
  // The scoresheet can lie with the talk, over it or under it.
  expect(at('score', 1200, 200)).toMatchObject({ score: { side: 'r' }, talk: { side: 'r' }, first: 'score' });
  expect(at('score', 1200, 700)).toMatchObject({ score: { side: 'r' }, talk: { side: 'r' }, first: 'talk' });
});

test('at the edge of the window it goes over it', () => {
  expect([3, 14, 200, 1430].map((x) => isOverTheEdge(x, FRAME))).toEqual([true, true, false, true]);
});

test('what shows a sheet or puts it away goes by what is in sight', () => {
  expect(toggled('talk', plan(), UNMOVED)).toEqual({ open: false });
  expect(toggled('list', plan(), UNMOVED)).toEqual({ open: true });
  // On a small window there is no room for all of them. One that is open and has no place comes.
  const small = { width: 960, height: 700 };
  const all: Moved = { ...UNMOVED, list: { open: true, w: null }, newest: 'list' };
  const crowded = planOf(small, {}, all);
  const hidden = (['talk', 'score', 'list'] as const).filter((name) => crowded.things[name]!.away);
  expect(hidden.length).toBeGreaterThan(0);
  for (const name of hidden) expect(toggled(name, crowded, all)).toEqual({ open: true });
});
