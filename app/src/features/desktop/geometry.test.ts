import { BAR, between, EDGE_WITH_BAR, GAP, holdOf, LABEL, listOpen, planAlone, planOf, tallOf, TOP, UNMOVED, type Lying, type Moved, type Place, type Plan, type Thing } from './geometry';

const at = (width: number, height: number, lying: Lying = {}, moved: Moved = UNMOVED) => planOf({ width, height }, lying, moved);
const inSight = (plan: Plan) => (Object.entries(plan.things) as [Thing, Place | null][]).filter((entry): entry is [Thing, Place] => entry[1] !== null && !entry[1].away);
const meets = (a: Place, b: Place) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const without = (name: 'talk' | 'score'): Moved => ({ ...UNMOVED, [name]: { ...UNMOVED[name], open: false } });
const WITH_LIST: Moved = { ...UNMOVED, list: { open: true, w: null }, newest: 'list' };

test.each([
  // Window, how it is held, board, talk, scoresheet, one over the other, list.
  [2560, 1440, 'table', 1296, 520, 280, false, true],
  [1920, 1080, 'table', 936, 392, 176, false, true],
  [1440, 900, 'table', 760, 380, 176, false, false],
  [1366, 1024, 'table', 880, 380, 380, true, false],
  [1280, 720, 'table', 576, 356, 224, false, false],
  [1180, 820, 'table', 680, 340, 340, true, false],
  [1100, 800, 'table', 656, 340, 340, true, false],
  [1024, 768, 'table', 576, 340, 340, true, false],
] as const)('%i by %i lies as the design has it', (width, height, hold, board, talk, score, stacked, list) => {
  const plan = at(width, height);
  expect(plan).toMatchObject({ hold, size: board, stacked });
  expect([plan.things.talk?.w, plan.things.score?.w, !plan.things.list?.away]).toEqual([talk, score, list]);
});

test.each([
  // Window, how it is held, the board, where the talk begins; then the same while the sheet is pulled up.
  [768, 1024, 'phone', 536, 612, 320, 390],
  [430, 932, 'phone', 424, 544, 200, 270],
  [390, 844, 'phone', 384, 504, 200, 270],
  [390, 664, 'phone', 264, 340, 200, 270],
  [360, 640, 'phone', 232, 308, 192, 262],
  [320, 568, 'phone', 192, 268, 120, 190],
  [844, 390, 'side', 352, 8, 352, 8],
  [667, 375, 'side', 336, 8, 336, 8],
  [568, 320, 'side', 224, 8, 224, 8],
] as const)('%i by %i lies in a hand as the design has it', (width, height, hold, board, talk, small, high) => {
  const low = at(width, height, { names: true });
  expect(low).toMatchObject({ hold, size: board });
  expect(low.things.talk?.y).toBe(talk);
  const up = at(width, height, { names: true, up: true });
  expect([up.size, up.things.talk?.y]).toEqual([small, high]);
});

test('a window that nothing has room in beside its board is laid out as a phone held upright, and a phone on its side is not', () => {
  for (const [width, height] of [[360, 225], [320, 256], [480, 270], [512, 384]] as const) {
    const tall = tallOf({ width, height });
    expect([tall, holdOf({ width, height: tall })]).toEqual([568, 'phone']);
  }
  for (const [width, height] of [[720, 450], [640, 360], [844, 390], [667, 331], [568, 320], [568, 232], [390, 844], [390, 400], [1440, 900]] as const) expect(tallOf({ width, height })).toBe(height);
});

test('a phone has room for four lines of the coach, over a row of answers and over the text box, however it is held', () => {
  const lines = 10 + 4 * 25;
  const wrong: string[] = [];
  for (let height = 540; height <= 940; height += 7) {
    for (const width of [320, 360, 390, 430]) {
      for (const names of [true, false]) {
        const low = at(width, height, { names }).things;
        if (low.pill!.y - 10 - low.talk!.y < 46 + lines + 70) wrong.push(`${width} by ${height}`);
        // The answers are on the text box there.
        const up = at(width, height, { names, up: true }).things;
        if (up.pill!.y - 8 - up.talk!.y < 46 + lines + 134) wrong.push(`${width} by ${height}, pulled up`);
        const typing = at(width, height, { names, typing: height - 260 }).things;
        if (typing.talk!.h < 46 + lines + 68) wrong.push(`${width} by ${height}, typing`);
      }
    }
  }
  for (const [width, height] of [[568, 320], [640, 320], [640, 360], [667, 331], [667, 375], [740, 360], [844, 340], [844, 390], [932, 430]] as const) {
    const { board, talk, pill } = at(width, height).things;
    if (talk!.h < 44 + lines + 142) wrong.push(`${width} by ${height}`);
    if (meets(board!, talk!) || meets(board!, pill!) || meets(talk!, pill!) || talk!.x + talk!.w > width) wrong.push(`${width} by ${height}, one over the other`);
    // No tabs there.
    const typing = at(width, height, { typing: 190 }).things;
    if (typing.talk!.h < lines + 68 || typing.board!.y + typing.board!.h > 190) wrong.push(`${width} by ${height}, typing`);
  }
  expect(wrong).toEqual([]);
});

test('the names stand beside the board of a low phone, where over and under it they would make it smaller', () => {
  expect(at(390, 844, { names: true }).names).toBe('over');
  const low = at(320, 568, { names: true });
  expect(low).toMatchObject({ names: 'r', size: at(320, 568).size });
  const { board } = low.things;
  expect(board!.x + board!.w + 10 + 96).toBeLessThanOrEqual(320 - 8);
});

test('at every size the board has whole squares, and nothing lies on another thing or over the edge', () => {
  const wrong: string[] = [];
  const kinds: readonly (readonly [string, Lying, Moved])[] = [
    ['as it begins', { names: true }, UNMOVED],
    ['with the list', { names: true }, WITH_LIST],
    ['without the scoresheet', { names: true }, without('score')],
    ['without the talk', {}, without('talk')],
    ['the talk at the left', {}, { ...UNMOVED, talk: { ...UNMOVED.talk, side: 'l' }, score: { ...UNMOVED.score, side: 'r' } }],
    ['both at the right', {}, { ...UNMOVED, score: { ...UNMOVED.score, side: 'r' }, first: 'talk' }],
    ['pulled as wide as they go', {}, { ...UNMOVED, talk: { ...UNMOVED.talk, w: 760 }, score: { ...UNMOVED.score, w: 420 } }],
    ['two boards', { two: 'r' }, UNMOVED],
    ['two boards with the list', { two: 'l', names: true }, WITH_LIST],
    ['two boards without the scoresheet', { two: 'l', names: true }, without('score')],
    ['two boards without the talk', { two: 'r' }, without('talk')],
    ['two boards, the talk at the left', { two: 'r' }, { ...UNMOVED, talk: { ...UNMOVED.talk, side: 'l' }, score: { ...UNMOVED.score, side: 'r' } }],
    ['pulled up', { names: true, up: true }, UNMOVED],
  ];
  const sheets: readonly Thing[] = ['board', 'beside', 'talk', 'score', 'list'];
  for (let width = 320; width <= 2600; width += 37) {
    for (let height = 320; height <= 1500; height += 59) {
      for (const [name, lying, moved] of kinds) {
        const plan = at(width, height, lying, moved);
        // In a hand the pill stands on the talk.
        const things = inSight(plan).filter(([thing]) => sheets.includes(thing) || (thing === 'pill' && plan.hold === 'table'));
        const over = things.some(([, a], index) => things.slice(index + 1).some(([, b]) => meets(a, b)));
        const out = things.some(([, { x, y, w, h }]) => x < 0 || y < 0 || x + w > width || y + h > height || w < 0 || h < 0);
        // A window that is too small for a sheet and a board of any use is nobody's.
        const least = plan.hold === 'table' && width >= 760 && height >= 480;
        if (plan.size % 8 !== 0 || (least && (over || out)) || (plan.hold !== 'table' && height >= 560 && (over || out))) wrong.push(`${width} by ${height}, ${name}`);
      }
    }
  }
  expect(wrong).toEqual([]);
});

test('on a window wider than 900 no sheet makes the board smaller than 400', () => {
  const wrong: string[] = [];
  for (let width = 901; width <= 2600; width += 13) {
    for (const height of [720, 800, 900, 1080]) {
      if (holdOf({ width, height }) !== 'table') continue;
      for (const moved of [UNMOVED, WITH_LIST, { ...WITH_LIST, newest: 'talk' }, { ...UNMOVED, talk: { ...UNMOVED.talk, w: 760 } }] as const) {
        if (at(width, height, {}, moved).size < 400) wrong.push(`${width} by ${height}`);
      }
    }
  }
  expect(wrong).toEqual([]);
});

test('where there is no room for all, the sheet that was opened last has its place', () => {
  const seen = (moved: Moved) => (['talk', 'score', 'list'] as const).filter((name) => !at(1000, 700, {}, moved).things[name]?.away);
  // The talk goes for the list, and the narrow scoresheet still has its room.
  expect(seen(WITH_LIST)).toEqual(['score', 'list']);
  expect(seen({ ...WITH_LIST, newest: 'talk' })).toEqual(['talk', 'score']);
  // With room for them all it makes no difference.
  expect(at(1920, 1080, {}, WITH_LIST).things).toEqual(at(1920, 1080, {}, { ...WITH_LIST, newest: 'score' }).things);
});

test('the list lies there from the beginning on a wide window, until it is put away', () => {
  expect(listOpen(UNMOVED, { width: 1699, height: 900 })).toBe(false);
  expect(listOpen(UNMOVED, { width: 1700, height: 900 })).toBe(true);
  expect(listOpen({ ...UNMOVED, list: { open: false, w: null } }, { width: 2560, height: 1440 })).toBe(false);
});

test('without the scoresheet the names stand beside the board where there is room, so that it does not become smaller', () => {
  const plan = at(1440, 900, { names: true }, without('score'));
  expect(plan).toMatchObject({ names: 'l', size: at(1440, 900, { names: true }).size });
  expect(plan.things.board!.x).toBeGreaterThanOrEqual(20 + 160 + 20);
  expect(plan.things.board!.x + plan.things.board!.w).toBeLessThan(plan.things.talk!.x);
  // On the other side of the board than the talk, and with the board alone where the scoresheet was.
  expect(at(1440, 900, { names: true }, { ...without('score'), talk: { ...UNMOVED.talk, side: 'l' } }).names).toBe('r');
  expect(at(1440, 900, { names: true }, { ...without('score'), talk: { ...UNMOVED.talk, open: false } }).names).toBe('l');
});

test('where there is no such room they stand over and under it, and it makes room for them', () => {
  const plan = at(1100, 800, { names: true }, without('score'));
  expect(plan.names).toBe('over');
  expect(plan.things.board!.y).toBeGreaterThanOrEqual(78);
  expect(plan.things.board!.y + plan.things.board!.h + 34).toBeLessThanOrEqual(plan.things.pill!.y);
  // Nobody is named in a puzzle, and with the scoresheet they stand there.
  expect(at(1440, 900, {}, without('score')).names).toBeNull();
  expect(at(1440, 900, { names: true }).names).toBeNull();
});

test('a sheet that is put away gives its room to the board, and leaves a tongue at the edge on its side', () => {
  const plan = at(1100, 800, {}, without('talk'));
  expect(plan.things.talk).toMatchObject({ away: true, x: 1140 });
  expect(plan.things.tongueTalk).toMatchObject({ x: 1086, w: 14 });
  expect(plan.things.tongueScore).toBeNull();
  expect(plan.stacked).toBe(false);
  const left = at(1100, 800, {}, { ...UNMOVED, talk: { ...UNMOVED.talk, open: false, side: 'l' } });
  expect(left.things.tongueTalk!.x).toBe(0);
  expect(left.things.talk!.x).toBeLessThan(-300);
});

test('a tongue at the left never lies over the chances and the numbers of the ranks, which stand beside the board', () => {
  const wrong: string[] = [];
  const both: Moved = { ...without('score'), talk: { ...UNMOVED.talk, open: false } };
  const talkLeft: Moved = { ...UNMOVED, talk: { open: false, side: 'l', w: null }, score: { ...UNMOVED.score, side: 'r' } };
  for (let width = 760; width <= 2600; width += 7) {
    for (const height of [600, 720, 800, 900, 1080, 1440]) {
      if (holdOf({ width, height }) !== 'table') continue;
      for (const lying of [{}, { names: true }, { two: 'l' }, { two: 'r' }] as const) {
        for (const moved of [without('score'), both, talkLeft]) {
          const { board, beside, talk, score, tongueTalk, tongueScore } = at(width, height, lying, moved).things;
          const tongue = [tongueTalk, tongueScore].find((one) => one?.x === 0)!;
          const right = Math.max(...[board, beside, talk, score].map((one) => (one && !one.away ? one.x + one.w : 0)));
          if (board!.x - ('two' in lying ? 0 : BAR) < tongue.w || right > width - GAP) wrong.push(`${width} by ${height}, ${JSON.stringify(lying)}`);
        }
      }
    }
  }
  expect(wrong).toEqual([]);
  // The board alone gives its room for that: the talk is as wide with the scoresheet as without it.
  for (const width of [1280, 1440, 1920]) expect(at(width, 900, {}, without('score')).things.talk!.w).toBe(at(width, 900).things.talk!.w);
});

test('what a hand has made wider stays within what the sheet and the board can bear', () => {
  const talk = (w: number, width = 1440) => at(width, 900, {}, { ...UNMOVED, talk: { ...UNMOVED.talk, w } }).things.talk!.w;
  expect([talk(500), talk(100), talk(2000), talk(760, 1000)]).toEqual([500, 300, 740, 496]);
  // The talk that nobody pulled gives way to the scoresheet, and one that was pulled does not.
  expect(at(1920, 1080).things.talk!.w).toBeLessThan(520);
  expect(at(1920, 1080, {}, { ...UNMOVED, talk: { ...UNMOVED.talk, w: 520 } }).things.talk!.w).toBe(520);
});

test('what a hand has made wider leaves two boards 400 each as well, and sends no sheet away', () => {
  const wide: Moved = { ...UNMOVED, talk: { ...UNMOVED.talk, w: 760 }, score: { ...UNMOVED.score, w: 420 } };
  for (const newest of ['talk', 'score'] as const) {
    const plan = at(1440, 900, { two: 'r' }, { ...wide, newest });
    expect([plan.size, plan.things.talk!.w, plan.things.talk!.away, plan.things.score!.away]).toEqual([400, 552, undefined, undefined]);
    // Too low for the scoresheet to lie under them.
    const low = at(1800, 650, { two: 'r' }, { ...wide, newest, list: { open: false, w: null } });
    expect(low).toMatchObject({ size: 400, under: false, stacked: false });
    expect([low.things.talk!.away, low.things.score!.away]).toEqual([undefined, undefined]);
  }
  // Where they have less than that already the talk goes no further than it is by itself.
  expect(at(1100, 800, { two: 'r' }, wide).things.talk!.w).toBe(at(1100, 800, { two: 'r' }).things.talk!.w);
});

test('while an edge is pulled the board gives way: no sheet leaps to another place, and none moves that is not pulled', () => {
  const wrong: string[] = [];
  for (const width of [1024, 1280, 1440, 1700, 1920, 2560]) {
    const plans = Array.from({ length: 460 }, (_, index) => at(width, 900, {}, { ...UNMOVED, talk: { ...UNMOVED.talk, w: 300 + index } }));
    if (new Set(plans.map(({ stacked }) => stacked)).size > 1) wrong.push(`${width}: one over the other, or not`);
    plans.slice(1).forEach(({ things, size }, index) => {
      const before = plans[index]!;
      const [now, last] = [things.talk!, before.things.talk!];
      // The edge under the hand only ever goes one way, and the outer one is never pushed back.
      if (now.x > last.x) wrong.push(`${width}: the edge comes back from ${last.x}`);
      if (now.x + now.w < last.x + last.w) wrong.push(`${width}: the outer edge comes back from ${last.x + last.w}`);
      if (size > before.size || size < 400) wrong.push(`${width}: a board of ${size}`);
    });
  }
  expect(wrong).toEqual([]);
});

describe('where the scoresheet goes over the talk', () => {
  const ALONE: Moved = { ...UNMOVED, list: { open: false, w: null } };
  const TURNED: Moved = { ...ALONE, talk: { ...UNMOVED.talk, side: 'l' }, score: { ...UNMOVED.score, side: 'r' } };
  const away = (moved: Moved): Moved => ({ ...moved, score: { ...moved.score, open: false } });
  const together = (moved: Moved): Moved => ({ ...moved, score: { ...moved.score, side: moved.talk.side } });
  const upTo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
  const seen = (plan: Plan) => inSight(plan).map(([name]) => name).join();

  /** Every step of one pixel on a table, from the smallest window to the largest: the two plans, and how far an edge of these goes. */
  function* steps(moved: Moved, names: readonly Thing[]) {
    const pulls = [
      ...upTo(0, 16).map((index) => ({ by: 'width', frames: upTo(760, 2600).map((width) => ({ width, height: 500 + 59 * index })) })),
      ...upTo(0, 20).map((index) => ({ by: 'height', frames: upTo(500, 1500).map((height) => ({ width: 760 + 89 * index, height })) })),
    ] as const;
    for (const { by, frames } of pulls) {
      const plans = frames.filter((frame) => holdOf(frame) === 'table').map((frame) => planOf(frame, {}, moved));
      for (const [index, plan] of plans.slice(1).entries()) {
        const last = plans[index]!;
        const far = Math.max(...names.map((name) => [last.things[name]!, plan.things[name]!]).flatMap(([was, now]) => [Math.abs(now!.x - was!.x), Math.abs(now!.x + now!.w - was!.x - was!.w)]));
        // A row of squares is 8. In a higher window the talk may give way in the same moment.
        yield { by, last, plan, leaps: far > (by === 'width' ? 8 : 12), said: `${plan.frame.width} by ${plan.frame.height}: ${far}` };
      }
    }
  }

  test.each([
    ['as it begins', ALONE],
    ['with the talk at the left', TURNED],
    ['with both on one side by a hand', together(ALONE)],
    ['without the scoresheet', away(ALONE)],
  ])('the board and the talk never leap while the window is pulled, %s', (_, moved) => {
    const all = [...steps(moved, ['board', 'talk'])];
    expect(all.filter(({ leaps }) => leaps).map(({ said }) => said)).toEqual([]);
    if (moved.score.open && moved.score.side !== moved.talk.side) {
      for (const by of ['width', 'height']) expect(all.filter((step) => step.by === by && step.plan.stacked !== step.last.stacked).length).toBeGreaterThan(10);
    }
  });

  test('with the list everything goes to another place only in the one step in which a sheet does', () => {
    const leaps = [...steps(WITH_LIST, ['board', 'talk', 'list'])].filter((step) => step.leaps);
    expect(leaps.filter(({ last, plan }) => last.stacked === plan.stacked && seen(last) === seen(plan)).map(({ said }) => said)).toEqual([]);
    expect(leaps.length).toBeGreaterThan(10);
  });

  describe('and where the list comes and goes by itself', () => {
    const LOW = upTo(0, 46).map((index) => 500 + 10 * index);

    test('it goes there once while a window that is up to 960 high is made smaller down to 1100, and does not come back', () => {
      const often = (height: number) => {
        const plans = upTo(1100, 2600).map((width) => at(width, height));
        return plans.slice(1).filter(({ stacked }, index) => stacked !== plans[index]!.stacked).length;
      };
      expect(LOW.filter((height) => often(height) > 1)).toEqual([]);
      expect(LOW.filter((height) => often(height) === 1).length).toBeGreaterThan(30);
    });

    test('where the list gives way, a sheet that a hand has made wider takes from the board what it takes in a wider window, and what this one is narrower, and none has to go', () => {
      const HAND: readonly (readonly [string, Moved])[] = [
        ['nothing', WITH_LIST],
        ['the talk', { ...WITH_LIST, talk: { ...UNMOVED.talk, w: 520 } }],
        ['the scoresheet', { ...WITH_LIST, score: { ...UNMOVED.score, w: 420 } }],
        ['the list', { ...WITH_LIST, list: { open: true, w: 400 } }],
        ['the list, opened last', { ...WITH_LIST, list: { open: true, w: 400 }, newest: 'list' }],
        ['all of them', { ...WITH_LIST, talk: { ...UNMOVED.talk, w: 760 }, score: { ...UNMOVED.score, w: 420 }, list: { open: true, w: 400 } }],
      ];
      const wrong: string[] = [];
      for (const height of [...LOW, 1080, 1200]) {
        const fits = upTo(1100, 2600).find((width) => (({ stacked, things: { list, talk } }) => !stacked && !list!.away && list!.w === 272 && talk!.w >= Math.min(380, Math.round(width * 0.278)))(at(width, height, {}, WITH_LIST)))!;
        for (const [name, moved] of HAND) {
          const { size } = at(fits, height, {}, moved);
          for (let less = 1; !at(fits - less, height, {}, WITH_LIST).stacked; less++) {
            const plan = at(fits - less, height, {}, moved);
            // A list or a talk that is pulled does not give way, so the board gives what the window lacks, in whole squares.
            const own = Math.max(Math.min(400, size), size - (name === 'nothing' ? 0 : less + 7));
            const { talk, score, list } = plan.things;
            if (plan.stacked || plan.size < own || [talk, score, list].some((sheet) => sheet!.away)) wrong.push(`${fits - less} by ${height}, ${name}: ${plan.size} and not ${own}`);
          }
        }
      }
      expect(wrong).toEqual([]);
    });

    test('before the scoresheet goes, the list gives way and then the talk, and neither is too narrow to read', () => {
      const widths = (width: number, moved?: Moved) => (({ stacked, things: { list, talk } }) => [stacked, list!.w, talk!.w])(at(width, 900, {}, moved));
      expect([1740, 1700].map((width) => widths(width))).toEqual([[false, 272, 388], [false, 240, 380]]);
      expect([1690, 1650, 1640, 1639].map((width) => widths(width, WITH_LIST))).toEqual([[false, 230, 380], [false, 220, 350], [false, 220, 340], [true, 272, 456]]);
    });
  });

  test('neither the talk nor the edge of the board at it moves when the scoresheet is put away or laid there by a hand', () => {
    const wrong: string[] = [];
    let many = 0;
    for (let width = 760; width <= 2600; width += 13) {
      for (let height = 500; height <= 1500; height += 37) {
        for (const moved of [ALONE, TURNED]) {
          const before = at(width, height, { names: true }, moved);
          if (!before.stacked) continue;
          many += 1;
          const edge = ({ things: { board } }: Plan) => (moved === ALONE ? board!.x + board!.w : board!.x);
          for (const [name, lying, next] of [['away', {}, away(moved)], ['away with the names', { names: true }, away(moved)], ['laid there', { names: true }, together(moved)]] as const) {
            const after = at(width, height, lying, next);
            // What is less than a row of squares is at the right of the board, and half of one at most where the names stand at it.
            if (after.things.talk!.w !== before.things.talk!.w || Math.abs(after.things.talk!.x - before.things.talk!.x) > 4 || Math.abs(edge(after) - edge(before)) > 4) wrong.push(`${width} by ${height}, ${name}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(many).toBeGreaterThan(1000);
  });
});

test('while the window is pulled and the board gives way by whole squares, its left edge is still and its right one never goes back', () => {
  const wrong: string[] = [];
  let rows = 0;
  for (const [name, lying, moved] of [['one board', {}, UNMOVED], ['with the list', {}, WITH_LIST], ['two boards', { two: 'r' }, UNMOVED]] as const) {
    for (const height of [640, 720, 800, 900, 1000]) {
      const plans = Array.from({ length: 1840 }, (_, index) => at(2600 - index, height, lying, moved)).filter(({ hold }) => hold === 'table');
      plans.slice(1).forEach((plan, index) => {
        const last = plans[index]!;
        const lies = ({ stacked, things: { talk, score, list } }: Plan) => [stacked, talk!.w, score!.w, talk!.away, score!.away, list!.away].join();
        const edges = ({ things: { board, beside } }: Plan) => [board!.x, (beside ?? board!).x + (beside ?? board!).w] as const;
        if (plan.size === last.size || plan.stacked !== last.stacked || lies(plan) !== lies(last)) return;
        rows += 1;
        const [left, right] = edges(plan).map((x, side) => x - edges(last)[side]!) as [number, number];
        if (left !== 0 || right >= 0) wrong.push(`${plan.frame.width} by ${height}, ${name}: ${left} and ${right}`);
      });
    }
  }
  expect(wrong).toEqual([]);
  expect(rows).toBeGreaterThan(300);
});

test('while the list is pulled the two sheets keep their place, and the talk its width as long as the board has room to give', () => {
  for (const [width, height] of [[1700, 900], [1920, 945], [1920, 1080], [1920, 1113], [2560, 1440]] as const) {
    for (const moved of [UNMOVED, without('score')]) {
      const plans = Array.from({ length: 181 }, (_, index) => at(width, height, {}, { ...moved, list: { open: true, w: 220 + index } }));
      expect(new Set(plans.map(({ stacked, things }) => `${stacked} ${things.talk!.w}`)).size).toBe(1);
    }
  }
});

test('while the talk is pulled beside two boards its outer edge is still, although they give way by sixteen at once', () => {
  const right = Array.from({ length: 140 }, (_, index) => at(1440, 900, { two: 'r' }, { ...UNMOVED, talk: { ...UNMOVED.talk, w: 410 + index } }).things.talk!).map(({ x, w }) => x + w);
  expect(new Set(right)).toEqual(new Set([1420]));
});

test('one over the other they share the height, and either can be on top', () => {
  const under = at(1100, 800).things;
  expect(under.score!.y).toBeLessThan(under.talk!.y);
  expect(under.score!.h + under.talk!.h + 14).toBe(736);
  const over = at(1100, 800, {}, { ...UNMOVED, first: 'talk' }).things;
  expect(over.talk!.y).toBeLessThan(over.score!.y);
  expect(over.score!.h).toBe(under.score!.h);
  expect(at(1100, 800, {}, { ...UNMOVED, score: { ...UNMOVED.score, h: 9999 } }).things.talk!.h).toBeGreaterThanOrEqual(200);
});

test('a page has the board on it at the left, and only the list stays beside it', () => {
  const page = at(1440, 900, { page: 'board' });
  expect(page.size).toBe(536);
  const { leaf, board, pill, talk, score } = page.things;
  expect(meets(leaf!, board!) && board!.x + board!.w < leaf!.x + leaf!.w / 2).toBe(true);
  expect(pill!.y).toBeGreaterThan(board!.y + board!.h);
  expect([talk!.away, score!.away]).toEqual([true, true]);
  const wide = at(1920, 1080, { page: 'board' }).things;
  expect(wide.leaf!.x).toBe(wide.list!.x + wide.list!.w + GAP);
  // In a large window the page and the list stand in the middle together, and the board uses the room.
  const large = at(2560, 1440, { page: 'board' });
  expect(2560 - (large.things.leaf!.x + large.things.leaf!.w)).toBe(large.things.list!.x);
  expect(large.size).toBeGreaterThan(900);
  // On a phone the board is only there when the page shows something on it.
  expect(at(390, 844, { page: 'board' }).things.board).toMatchObject({ w: 104, h: 104 + EDGE_WITH_BAR });
  expect(at(390, 844, { page: 'none' }).things.board!.away).toBe(true);
});

test('a page ends on the line of the list beside it, and its bar stands as far over that as its text box, on one line with it', () => {
  // styles/library.css keeps the text box 12 over the foot of the page, and both are as high.
  for (const [width, height] of [[1100, 800], [1440, 900], [1920, 945], [1920, 1080], [2560, 1440]] as const) {
    const { leaf, pill, list } = at(width, height, { page: 'board' }).things;
    const foot = leaf!.y + leaf!.h;
    if (!list!.away) expect(foot).toBe(list!.y + list!.h);
    expect(foot - (pill!.y + pill!.h)).toBe(12);
  }
});

test('a phone gives a board that is worked on its width, with its pieces and what begins from it under it, and a table changes nothing for it', () => {
  // The trays are as large as the squares, up to 72, so a tablet has them higher.
  for (const [width, height, least, under] of [[390, 844, 384, 205], [390, 664, 320, 205], [360, 640, 280, 205], [320, 568, 216, 205], [768, 1024, 576, 261], [820, 1180, 720, 261]] as const) {
    const { size, things } = at(width, height, { page: 'large' });
    expect(size).toBeGreaterThanOrEqual(least);
    expect(things.board!.away).toBeUndefined();
    expect(things.leaf!.y).toBeGreaterThanOrEqual(things.board!.y + things.board!.h);
    expect(things.pill!.y - things.leaf!.y).toBeGreaterThanOrEqual(under);
  }
  expect(at(390, 844, { page: 'large', typing: 400 }).things.board!.away).toBe(true);
  expect(at(1440, 900, { page: 'large' })).toEqual(at(1440, 900, { page: 'board' }));
  expect(at(844, 390, { page: 'large' })).toEqual(at(844, 390, { page: 'board' }));
});

test('what lies beside each other on a table begins on one line, in every window and before there is an app', () => {
  const wrong: string[] = [];
  const both: Moved = { ...UNMOVED, score: { ...UNMOVED.score, side: 'r' } };
  for (let width = 700; width <= 2600; width += 31) {
    for (let height = 500; height <= 1500; height += 47) {
      const frame = { width, height };
      if (holdOf(frame) !== 'table') continue;
      const plans = [planAlone(frame), at(width, height), at(width, height, {}, WITH_LIST), at(width, height, {}, both), at(width, height, { two: 'l' })];
      for (const { things, stacked, under } of plans) {
        // Of two sheets that lie over each other the upper one is beside the board, and under two boards lies none beside them.
        const row = [things.board, things.beside, under ? null : things.score, stacked ? null : things.talk, things.list].filter((one) => one && !one.away);
        if (new Set(row.map((one) => one!.y)).size > 1) wrong.push(`${width} by ${height}`);
      }
    }
  }
  expect(wrong).toEqual([]);
});

test('two boards lie beside each other and are the same size, whichever is meant, and the pill stands under that one', () => {
  const [left, right] = [at(1440, 900, { two: 'l' }), at(1440, 900, { two: 'r' })];
  expect([left.things.board, left.things.beside]).toEqual([right.things.board, right.things.beside]);
  expect(left.size).toBe(472);
  const middle = (place: Place | null) => place!.x + place!.w / 2;
  expect(middle(left.things.pill)).toBe(middle(left.things.board));
  expect(middle(right.things.pill)).toBe(middle(right.things.beside));
  // Under each there is room for its name, and the pill never stands out past the two.
  for (const [width, height] of [[1100, 800], [1440, 900], [2560, 1080]] as const) {
    const { board, beside, pill } = at(width, height, { two: 'r' }).things;
    expect(board!.y + board!.h + LABEL).toBeLessThanOrEqual(pill!.y);
    expect(pill!.x + pill!.w).toBeLessThanOrEqual(beside!.x + beside!.w);
  }
  // A phone shows the one that is meant.
  expect(at(390, 844, { two: 'l' }).things).toEqual(at(390, 844).things);
});

test('the scoresheet lies under two boards, as wide as they are together, and the talk has the full height beside them', () => {
  for (const [width, height, moved] of [[1440, 900, UNMOVED], [1920, 1080, UNMOVED], [1920, 1080, WITH_LIST], [1920, 945, UNMOVED], [1100, 800, UNMOVED]] as const) {
    const plan = at(width, height, { two: 'r' }, moved);
    const { board, beside, score, talk, pill, gripScore } = plan.things;
    expect(plan).toMatchObject({ under: true, stacked: false });
    expect(score).toMatchObject({ x: board!.x, w: beside!.x + beside!.w - board!.x });
    // Under the names of the boards, and over the pill.
    expect(score!.y).toBeGreaterThanOrEqual(board!.y + board!.h + LABEL);
    expect(score!.y + score!.h).toBeLessThan(pill!.y);
    expect(talk).toMatchObject({ y: TOP, h: at(width, height, { two: 'r' }, { ...moved, score: { ...moved.score, open: false } }).things.talk!.h });
    // It takes no width from anything, so there is nothing to pull.
    expect(gripScore).toBeNull();
    // The boards are as large as if it were not there.
    expect(plan.size).toBeGreaterThanOrEqual(at(width, height, { two: 'r' }, { ...moved, score: { ...moved.score, open: false } }).size);
  }
});

test('where three rows of moves have no room under two boards, and with one board, the scoresheet lies at the side', () => {
  expect(at(1366, 650, { two: 'l' }).under).toBeFalsy();
  expect(at(1440, 900).under).toBeFalsy();
  let last: Plan | null = null;
  for (let height = 600; height <= 1200; height += 7) {
    const plan = at(1440, height, { two: 'l' });
    if (plan.under) expect(plan.things.score!.h).toBeGreaterThanOrEqual(44 + 12 + 3 * 28);
    // Once there is room there is room in every higher window.
    if (last?.under) expect(plan.under).toBe(true);
    last = plan;
  }
  expect(last!.under).toBe(true);
});

test('one step back the sheets go to their own sides, and the board only looks smaller', () => {
  const back = { board: { x: 60, y: 80, w: 320, h: 328 }, beside: null };
  const plan = at(1440, 900, { back });
  expect(plan.size).toBe(at(1440, 900).size);
  expect(plan.things.board).toEqual(back.board);
  expect(plan.things.talk).toMatchObject({ away: true, x: 1480 });
  expect(plan.things.score).toMatchObject({ away: true });
  expect(plan.things.score!.x).toBeLessThan(0);
  expect(plan.things.gripTalk).toBeNull();
  // A page goes down, and so does the talk of a phone.
  expect(at(1440, 900, { page: 'board', back }).things.leaf!.y).toBeGreaterThan(900);
  expect(at(390, 844, { back }).things.talk!.y).toBeGreaterThan(844);
  // The pill comes to the middle, where the field to look for one of them is.
  expect(plan.things.pill).toEqual({ x: 480, y: 836, w: 480, h: 52 });
  expect(at(390, 844, { back }).things.pill).toMatchObject({ x: 10, y: 782, w: 370 });
  // It stands on the keyboard of a phone, and over what the glass keeps at the foot.
  expect(at(390, 844, { back, finding: 508 }).things.pill!.y).toBe(446);
  expect(planOf({ width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } }, { back }).things.pill!.y).toBe(844 - 34 - 52);
});

test('the keyboard of a phone leaves the words and the text box, and the board as far as it fits', () => {
  const typing = at(390, 844, { names: true, typing: 508 });
  // In the room of the boards that hang over it.
  expect(typing.things.board!.y).toBe(10);
  expect(typing.size).toBe(176);
  expect(typing.things.talk!.y + typing.things.talk!.h).toBe(508);
  expect(typing.things.pill!.away).toBe(true);
  // The field for a name can be one of those boards, so they keep their room.
  expect(at(390, 844, { names: true, typing: 508, naming: true }).things.board!.y).toBe(at(390, 844, { names: true, up: true }).things.board!.y);
  const low = at(320, 568, { typing: 232 }).things;
  expect(low.board!.away).toBe(true);
  expect(low.talk).toMatchObject({ y: 8, h: 224 });
});

describe('a phone with a notch and a bar at its foot', () => {
  const upright = { width: 390, height: 844, safe: { top: 0, right: 0, bottom: 34, left: 0 } };
  const onSide = { width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } };

  test('nothing to press lies on what the glass keeps, and a sheet goes on under it', () => {
    const { talk, pill } = planOf(upright, { names: true }).things;
    expect(pill!.y + pill!.h).toBe(844 - 34);
    expect(talk!.y + talk!.h).toBe(844);
    const side = planOf(onSide);
    expect(side.hold).toBe('side');
    expect(side.things.board!.x).toBeGreaterThanOrEqual(47);
    expect(side.things.talk!.x + side.things.talk!.w).toBeLessThanOrEqual(844 - 45);
    expect(side.things.pill!.y + side.things.pill!.h).toBeLessThanOrEqual(390 - 19);
    // A page covers the thread under it from edge to edge, with its board clear of the notch.
    const page = planOf(onSide, { page: 'board' }).things;
    expect(page.leaf).toEqual({ x: 0, y: 0, w: 844, h: 390 });
    expect(page.board!.x).toBeGreaterThanOrEqual(47);
  });

  test('what is put away is off the glass, and not only off its free part', () => {
    for (const [frame, lying] of [[upright, { names: true }], [upright, { page: 'none' }], [onSide, {}], [onSide, { typing: 200 }], [upright, { typing: 500 }]] as const) {
      for (const [name, at] of Object.entries(planOf(frame, lying).things)) {
        if (at?.away) expect([name, at.x + at.w <= 0 || at.x >= frame.width || at.y >= frame.height]).toEqual([name, true]);
      }
    }
  });

  test('a keyboard covers the foot, so that nothing is left free over it', () => {
    const { talk } = planOf(upright, { typing: 508 }).things;
    expect(talk!.y + talk!.h).toBe(508);
    const menu = planOf(upright, { finding: 508 }).things;
    expect(menu.pill!.y).toBe(508 - 62);
  });

  test('what it keeps at the top moves everything down by as much', () => {
    const [plain, kept] = [planOf({ width: 390, height: 797 }).things, planOf({ width: 390, height: 844, safe: { top: 47, right: 0, bottom: 0, left: 0 } }).things];
    expect(kept.board).toEqual({ ...plain.board, y: plain.board!.y + 47 });
    expect(kept.talk).toEqual({ ...plain.talk, y: plain.talk!.y + 47 });
  });

  test('a glass that keeps nothing changes nothing', () => {
    const none = { top: 0, right: 0, bottom: 0, left: 0 };
    for (const [width, height] of [[390, 844], [844, 390], [768, 1024], [1440, 900]] as const) {
      expect(planOf({ width, height, safe: none }, { names: true }).things).toEqual(at(width, height, { names: true }).things);
    }
    expect(planAlone({ width: 390, height: 844, safe: none }).things).toEqual(planAlone({ width: 390, height: 844 }).things);
  });
});

test('a keyboard that came up for the menu of the pill lifts the pill, and leaves the rest where it lies', () => {
  for (const [width, height, finding] of [[390, 844, 508], [844, 390, 200], [820, 1180, 800]] as const) {
    const [low, lifted] = [at(width, height).things, at(width, height, { finding }).things];
    expect(lifted.pill).toEqual({ ...low.pill, y: finding - 62 });
    expect({ ...lifted, pill: null }).toEqual({ ...low, pill: null });
  }
  // A small window of a computer has no such keyboard.
  expect(at(1100, 800, { finding: 500 })).toEqual(at(1100, 800));
});

test('between two plans a thing is as far along as the finger', () => {
  const [low, up] = [at(390, 844).things.board!, at(390, 844, { up: true }).things.board!];
  expect(between(low, up, 0)).toEqual({ x: low.x, y: low.y, w: low.w, h: low.h });
  expect(between(low, up, 1)).toEqual({ x: up.x, y: up.y, w: up.w, h: up.h });
  expect(between(low, up, 0.5).w).toBe((low.w + up.w) / 2);
});

test.each([
  [1440, 900, 'table', 784],
  [1100, 800, 'table', 664],
  [390, 844, 'phone', 384],
  // All four answers are seen.
  [360, 740, 'phone', 296],
  [390, 664, 'phone', 224],
  [320, 568, 'phone', 160],
  [844, 390, 'side', 352],
] as const)('before there is an app, %i by %i has a board and one sheet', (width, height, hold, size) => {
  const plan = planAlone({ width, height });
  expect(plan).toMatchObject({ hold, size });
  const { board, talk } = plan.things;
  expect(meets(board!, talk!)).toBe(false);
  expect(talk!.x + talk!.w).toBeLessThanOrEqual(width);
  expect(talk!.y + talk!.h).toBeLessThanOrEqual(height);
});
