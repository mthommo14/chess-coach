import { holdOf, planOf, SCORE, TALK, UNMOVED, type Moved, type Plan, type SheetName } from '../../geometry';
import { carried, hasWidth, isFlat, isInSight, isOverTheEdge, pulled, sideOf, STEP, toggled, untouched } from './moving';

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
  // The board has 400 at least, and the chances and the scoresheet their places.
  const wide = { width: 1536, height: 864 };
  expect(planOf(wide, {}, pull('talk', -2000, 0, UNMOVED, wide).moved).things.talk!.w).toBe(TALK.most);
  const at = (w: number) => pull('talk', width(UNMOVED, 'talk') - w, 0, UNMOVED);
  expect(at(TALK.least - 40)).toMatchObject({ gone: false, moved: { talk: { w: TALK.least } } });
  // It comes back as wide as is best, and not as narrow as it was when it went.
  expect(at(TALK.least * 0.5)).toMatchObject({ gone: true, moved: { talk: { w: null } } });
});

describe('an edge that is pulled, in windows of all sizes, with one board and with two', () => {
  const SHEETS: readonly SheetName[] = ['talk', 'score', 'list'];
  const LISTED: Moved = { ...UNMOVED, list: { open: true, w: null } };
  const LAID: Readonly<Record<string, Moved>> = {
    'as it begins': UNMOVED,
    'the scoresheet opened last': { ...UNMOVED, newest: 'score' },
    'with the list': LISTED,
    'the list opened last': { ...LISTED, newest: 'list' },
    'the talk at the left': { ...UNMOVED, talk: { ...UNMOVED.talk, side: 'l' }, score: { ...UNMOVED.score, side: 'r' }, newest: 'score' },
    'both at the right': { ...UNMOVED, score: { ...UNMOVED.score, side: 'r' }, newest: 'score' },
    'without the scoresheet': { ...UNMOVED, score: { ...UNMOVED.score, open: false } },
    'without the talk': { ...UNMOVED, talk: { ...UNMOVED.talk, open: false }, newest: 'score' },
    'the talk pulled before': { ...UNMOVED, talk: { ...UNMOVED.talk, w: 500 }, newest: 'score' },
    'the scoresheet pulled before': { ...UNMOVED, score: { ...UNMOVED.score, w: 400 } },
  };
  const WINDOWS: readonly (readonly [number, number])[] = [
    [1280, 720], [1366, 768], [1366, 650], [1440, 900], [1100, 800], [1203, 733], [1800, 650], [1920, 650], [1920, 1080], [2560, 1440],
    // Where the list gives way, by itself and opened by a hand.
    [1750, 900], [1700, 945], [1500, 720],
    ...Array.from({ length: 12 }, (_, index) => [780 + index * 151, 560 + ((index * 97) % 700)] as const),
  ];

  interface Pull {
    readonly name: SheetName;
    /** So far into the table. */
    readonly way: number;
    readonly moved: Moved;
    readonly before: Plan;
    readonly result: Moved;
    readonly after: Plan;
    /** So far the edge has gone into the table. */
    readonly went: number;
    /** So often the table was worked out for it, which is done anew in every frame of a pull. */
    readonly tried: number;
  }
  const PULLS: readonly (Pull & { readonly said: string })[] = WINDOWS.flatMap(([width, height]) => {
    const frame = { width, height };
    if (holdOf(frame) !== 'table') return [];
    return ([null, 'r'] as const).flatMap((two) =>
      Object.entries(LAID).flatMap(([laid, moved]) => {
        const draft = (next: Moved) => planOf(frame, { two }, next);
        const before = draft(moved);
        return SHEETS.filter((name) => isInSight(name, before) && hasWidth(name, before)).flatMap((name) => {
          const left = sideOf(name, before, moved) === 'l';
          const edge = ({ things }: Plan) => (left ? things[name]!.x + things[name]!.w : -things[name]!.x);
          return [-90, -16, -1, 0, 1, 16, 130, 2000].flatMap((way) => {
            const tries = jest.fn(draft);
            const { gone, moved: result } = pulled(name, { x: left ? way : -way, y: 0 }, before, moved, tries);
            const after = draft(result);
            return gone ? [] : [{ name, way, moved, before, result, after, went: edge(after) - edge(before), tried: tries.mock.calls.length, said: `${width} by ${height}, ${two ? 'two boards' : 'one board'}, ${laid}: ${name} by ${way}` }];
          });
        });
      }),
    );
  });
  const wrong = (is: (pull: Pull) => boolean) => PULLS.filter(is).map(({ said }) => said);

  test('sends no sheet away', () => {
    expect(PULLS.length).toBeGreaterThan(4000);
    expect(wrong(({ before, after }) => SHEETS.some((name) => isInSight(name, before) && !isInSight(name, after)))).toEqual([]);
  });

  test('stops where a board would have less than 400, or less than it has where that is less already', () => {
    expect(wrong(({ before, after }) => after.size < Math.min(400, before.size))).toEqual([]);
  });

  test('goes the way of the hand, and never far past it', () => {
    expect(wrong(({ name, way, before, after, went }) => {
      const wider = after.things[name]!.w - before.things[name]!.w;
      // What waits for room comes when there is some, and may push the edge.
      const pushed = SHEETS.some((one) => !isInSight(one, before) && isInSight(one, after));
      return wider * way < 0 || (!pushed && (went * way < 0 || Math.abs(went) > Math.abs(way) + 8));
    })).toEqual([]);
  });

  test('is found with few tries, however far it is pulled', () => {
    expect(wrong(({ tried }) => tried > 40)).toEqual([]);
  });

  test('keeps the width that the sheet has there, and leaves everything as it was where it could not go anywhere', () => {
    expect(wrong(({ name, moved, before, result, after }) => (after.things[name]!.w === before.things[name]!.w ? result !== moved : result[name].w !== after.things[name]!.w))).toEqual([]);
  });
});

test('an arrow key takes the talk beside two boards as wide as they can bear, a step at a time', () => {
  const draft = (moved: Moved) => planOf(FRAME, { two: 'r' }, moved);
  for (const newest of ['talk', 'score'] as const) {
    let moved: Moved = { ...UNMOVED, newest };
    const widths = Array.from({ length: 12 }, () => {
      moved = pulled('talk', { x: -STEP, y: 0 }, draft(moved), moved, draft).moved;
      return draft(moved).things.talk!.w;
    });
    // 1440 less the margins, two boards of 400 with 28 between them, and what is between those and the talk.
    expect(widths.at(-1)).toBe(552);
    expect(widths.every((w, index) => w === 552 || w - (widths[index - 1] ?? 400) >= STEP - 4)).toBe(true);
    expect(draft(moved).size).toBe(400);
  }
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

test('under two boards the scoresheet keeps the side and the order that it has beside one', () => {
  const at = (name: 'talk' | 'score', x: number, y: number, moved: Moved) => {
    const two = planOf(FRAME, { two: 'r' }, moved);
    expect(two.under).toBe(true);
    return carried(name, { x, y }, 620, two, moved);
  };
  const together: Moved = { ...UNMOVED, score: { ...UNMOVED.score, side: 'r' }, first: 'talk' };
  for (const moved of [UNMOVED, together]) {
    for (const [x, y] of [[300, 200], [300, 800], [1200, 200], [1200, 800]] as const) expect(at('score', x, y, moved)).toEqual(moved);
  }
  // The talk has a side there, and still sends the scoresheet across, or both would be on one side beside one board.
  expect(at('talk', 300, 800, UNMOVED)).toEqual({ ...UNMOVED, talk: { ...UNMOVED.talk, side: 'l' }, score: { ...UNMOVED.score, side: 'r' } });
  expect(at('talk', 1200, 800, together)).toEqual(together);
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
