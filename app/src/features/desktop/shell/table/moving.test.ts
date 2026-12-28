import { holdOf, LIST, planOf, SCORE, TALK, UNMOVED, type Moved, type Plan, type SheetName, type Thing } from '../../geometry';
import { withSheet } from './kept';
import { carried, GRIPS, hasWidth, isFlat, isInSight, isOverTheEdge, pulled, pushed, sideOf, STEP, toggled, untouched } from './moving';

const FRAME = { width: 1440, height: 900 };
const plan = (moved: Moved = UNMOVED) => planOf(FRAME, {}, moved);
const width = (moved: Moved, name: 'talk' | 'score') => plan(moved).things[name]!.w;
const pull = (name: 'talk' | 'score', x: number, y: number, moved: Moved, frame = FRAME) => pulled(name, { x, y }, planOf(frame, {}, moved), moved, (next) => planOf(frame, {}, next));

test('an edge that is pulled away from its sheet makes it wider, on both sides', () => {
  const talk = width(UNMOVED, 'talk');
  expect(pull('talk', -60, 5, UNMOVED)).toEqual({ gone: false, moved: { ...UNMOVED, talk: { ...UNMOVED.talk, w: talk + 60 } } });
  // At the left it is as wide as the hand makes it, and has whole rows of the board more or less when it is let go.
  const score = width(UNMOVED, 'score');
  const left: Moved = { ...UNMOVED, talk: { ...UNMOVED.talk, side: 'l' }, score: { ...UNMOVED.score, side: 'r' } };
  const [wider, talkWider] = [pull('score', 30, 0, UNMOVED), pull('talk', 62, 0, left)];
  expect([wider.held!.things.score!.w, wider.moved.score.w]).toEqual([score + 30, score + 32]);
  expect([talkWider.held!.things.talk!.w, talkWider.moved.talk.w]).toEqual([width(left, 'talk') + 62, width(left, 'talk') + 64]);
});

test('while an edge is pulled each edge of a board goes one way only, a row of squares at a time, and is where it was when the hand lets go', () => {
  const LISTED: Moved = { ...UNMOVED, list: { open: true, w: null } };
  const TURNED: Moved = { ...UNMOVED, talk: { ...UNMOVED.talk, side: 'l' }, score: { ...UNMOVED.score, side: 'r' } };
  const wrong: string[] = [];
  let [steps, helds, far] = [0, 0, 0];
  for (const [width, height] of [[1024, 768], [1280, 720], [1366, 768], [1440, 900], [1510, 900], [1740, 900], [1920, 1080]] as const) {
    for (const two of [null, 'r'] as const) {
      for (const [laid, moved] of Object.entries({ begins: UNMOVED, listed: LISTED, turned: TURNED })) {
        const draft = (next: Moved) => planOf({ width, height }, { two }, next);
        const before = draft(moved);
        for (const name of ['talk', 'score', 'list'] as const) {
          if (!isInSight(name, before) || !hasWidth(name, before)) continue;
          const side = sideOf(name, before, moved);
          let last = before;
          for (let way = 1; way <= 140; way++) {
            const { moved: next, held } = pulled(name, { x: side === 'l' ? way : -way, y: 0 }, before, moved, draft);
            const [plan, after] = [held ?? draft(next), draft(next)];
            const edges = ({ things: { board, beside } }: Plan) => [board!.x, (beside ?? board!).x + (beside ?? board!).w];
            const by = edges(plan).map((x, index) => (side === 'l' ? 1 : -1) * (x - edges(last)[index]!));
            const said = `${width} by ${height}, ${two ? 'two boards' : 'one board'}, ${laid}: ${name} by ${way}`;
            if (by.some((one) => one < 0 || one > (two ? 16 : 8))) wrong.push(`${said} goes ${by}`);
            const [sheet, grip] = [plan.things[name]!, plan.things[GRIPS[name]]!];
            if (side === 'l' ? grip.x !== sheet.x + sheet.w || grip.x >= plan.things.board!.x : grip.x + grip.w !== sheet.x) wrong.push(`${said} has its grip at ${grip.x}`);
            // The sheet goes half a row at most, and more only from the most that it can have.
            const closes = Math.abs(after.things[name]!.w - plan.things[name]!.w);
            if (edges(after).join() !== edges(plan).join() || closes >= (two ? 16 : 8)) wrong.push(`${said} is let go`);
            far += closes > (two ? 8 : 4) ? 1 : 0;
            last = plan;
            steps += 1;
            helds += held ? 1 : 0;
          }
        }
      }
    }
  }
  expect(wrong).toEqual([]);
  expect(steps).toBeGreaterThan(5000);
  expect(helds).toBeGreaterThan(1000);
  expect(far).toBeLessThan(steps / 20);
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

  test('goes on with the hand over the edge of the window once the sheet gets no narrower, and everything else comes into its room by as much', () => {
    const [wrongs, went, atOnce]: [string[], string[], string[]] = [[], [], []];
    for (const { name, way, moved, before, said } of PULLS) {
      if (way !== 0) continue;
      const { frame } = before;
      const two = before.things.beside ? 'r' : null;
      const draft = (next: Moved) => planOf(frame, { two }, next);
      const side = sideOf(name, before, moved);
      const after = draft(withSheet(moved, name, false));
      const edge = ({ things }: Plan) => (side === 'l' ? things[name]!.x + things[name]!.w : frame.width - things[name]!.x);
      const { least } = pulled(name, { x: side === 'l' ? -edge(before) : edge(before), y: 0 }, before, moved, draft).past!;
      /** With the hand so far from where the sheet has its least. */
      const at = (far: number) => {
        const by = edge(before) - edge(least) + far;
        const { past } = pulled(name, { x: side === 'l' ? -by : by, y: 0 }, before, moved, draft);
        return past ? pushed(name, side, past, after) : null;
      };
      const steps = [1, 0.3, 0.6, 1].map((share, index) => (index === 0 ? 1 : Math.round(edge(least) * share)));
      const plans = steps.map(at);
      if (plans.includes(null)) {
        // Never a part of the way.
        if (plans.some((one) => one !== null)) wrongs.push(`${said}: only sometimes`);
        atOnce.push(said);
        continue;
      }
      went.push(said);
      const isSeen = (one: Thing, { things }: Plan) => things[one] !== null && !things[one].away;
      const others = (Object.keys(after.things) as Thing[]).filter((one) => one !== name && one !== GRIPS[name] && isSeen(one, least) && isSeen(one, after));
      plans.forEach((plan, index) => {
        const [sheet, board, last] = [plan!.things[name]!, plan!.things.board!, plan!.things.beside ?? plan!.things.board!];
        if (sheet.w !== least.things[name]!.w || Math.abs(edge(plan!) - (edge(least) - steps[index]!)) > 1) wrongs.push(`${said}: the edge at ${edge(plan!)}`);
        if (board.w % 8 !== 0 || board.w !== plan!.size || last.w !== plan!.size) wrongs.push(`${said}: a board of ${board.w}`);
        if (side === 'l' ? sheet.x + sheet.w > board.x : sheet.x < last.x + last.w) wrongs.push(`${said}: the sheet on the board`);
      });
      const isNear = (one: Thing, a: Plan, b: Plan, most: number) => (['x', 'y', 'w', 'h'] as const).every((what) => Math.abs(a.things[one]![what] - b.things[one]![what]) <= most);
      // It begins where everything lies, and ends where everything lies without the sheet.
      for (const one of others) if (!isNear(one, plans[0]!, least, 11) || !isNear(one, plans.at(-1)!, after, 0)) wrongs.push(`${said}: ${one} leaps`);
    }
    expect(wrongs).toEqual([]);
    expect(went.length).toBeGreaterThan(2 * atOnce.length);
    for (const [size, name] of [['1280 by 720', 'talk'], ['1366 by 768', 'talk'], ['1440 by 900', 'talk'], ['1920 by 1080', 'talk'], ['1440 by 900', 'score']] as const) expect(went).toContain(`${size}, one board, as it begins: ${name} by 0`);
  });
});

test('on a page of the library the edge of the list is under the hand too, and the page comes into its room', () => {
  const draft = (moved: Moved) => planOf({ width: 1172, height: 720 }, { page: 'board' }, moved);
  const listed: Moved = { ...UNMOVED, list: { open: true, w: null } };
  const before = draft(listed);
  expect(pulled('list', { x: -30, y: 0 }, before, listed, draft)).toEqual({ gone: false, moved: { ...listed, list: { open: true, w: LIST.w - 30 } } });
  const { past } = pulled('list', { x: -100, y: 0 }, before, listed, draft);
  const there = pushed('list', 'l', past!, draft(withSheet(listed, 'list', false)))!.things;
  expect([there.list!.x, there.list!.w]).toEqual([before.things.list!.x - 100 + LIST.w - LIST.least, LIST.least]);
  expect(there.leaf!.x).toBeGreaterThanOrEqual(there.list!.x + there.list!.w + 20);
  expect(there.leaf!.x).toBeLessThan(before.things.leaf!.x - 90);
  // The board goes with the page, and is no larger before the words beside it have made room.
  expect([there.board!.x - there.leaf!.x, there.board!.w]).toEqual([past!.least.things.board!.x - past!.least.things.leaf!.x, past!.least.size]);
  expect(there.pill!.w).toBe(past!.least.things.pill!.w);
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
