import { newBoard, PLAY, START_FEN, type Subject } from '../store/model';
import { pliesOf, sentenceFor } from './plies';
import { chaptersOf, courseOfAiGame, courseOfGame, pipsOf, passes, pipsToCome, plyAt, plyByKey, slotOf } from './slots';

const review = {
  moves: [
    { ply: 1, san: 'e4', eval_cp: 30, label: 'Best', mark: null },
    { ply: 2, san: 'f6', eval_cp: 120, label: 'Mistake', mark: null },
    { ply: 3, san: 'd4', eval_cp: 110, label: 'Good', mark: null },
    { ply: 4, san: 'g5', eval_cp: 9999, label: 'Blunder', mark: 'allowed_mate' },
    { ply: 5, san: 'Qh5#', eval_cp: 10000, label: 'Best', mark: null },
  ].map((move) => ({ ...move, fen_before: `8/8/8/8/8/8/8/8 ${move.ply % 2 ? 'w' : 'b'} - - 0 ${Math.ceil(move.ply / 2)}` })),
  line: [],
  moments: [{ ply: 2 }, { ply: 4 }],
} as unknown as Parameters<typeof courseOfGame>[0];

test('which row a board has follows from what it is about, before anything is loaded', () => {
  const kinds: Subject['kind'][] = ['walk', 'game', 'ai', 'puzzles', 'play', 'lesson', 'note'];
  expect(kinds.map((kind) => slotOf({ subject: { kind } as Subject }))).toEqual(['chapters', 'graph', 'graph', 'pips', null, null, null]);
  expect(slotOf({ subject: { kind: 'puzzles', count: 1 } as Subject })).toBeNull();
});

test('the parts of a lesson are as full as the player has come', () => {
  const walk = {
    parts: [
      { id: 'a', name: 'The moves', steps: 7, done: true },
      { id: 'b', name: 'What comes next', steps: 4, done: false },
      { id: 'c', name: 'A trap', steps: null, done: false },
    ],
    part: 'b',
    step: 3,
    steps: 4,
    status: 'going',
  } as const;
  expect(chaptersOf(walk).map((one) => [one.done, one.current])).toEqual([[1, false], [0.5, true], [0, false]]);
  expect(chaptersOf({ ...walk, status: 'part_done' })[1]!.done).toBe(1);
  expect(chaptersOf({ ...walk, step: 1 })[1]!.done).toBe(0);
});

describe('the course of a game', () => {
  const course = courseOfGame(review);

  test('one share for every position, and the moments by name', () => {
    expect(course.shares.map(Math.round)).toEqual([50, 52, 58, 57, 100, 100]);
    expect(course.total).toBe(5);
    expect(course.moments).toEqual([
      { ply: 2, grade: 'mistake', name: '1...f6, mistake' },
      { ply: 4, grade: 'allowed_mate', name: '2...g5, allowed mate' },
    ]);
  });

  test('has room for the moves that Stockfish has not come to yet', () => {
    const growing = courseOfGame({ ...review, moves: review.moves.slice(0, 2), line: review.moves });
    expect([growing.shares.length, growing.total]).toEqual([3, 5]);
    expect(growing.moments.map(({ ply }) => ply)).toEqual([2]);
  });

  test('a place on it is the nearest move, and beside a moment the moment', () => {
    expect([-20, 0, 95, 140, 205, 500, 900].map((x) => plyAt(x, 500, course))).toEqual([0, 0, 1, 1, 2, 5, 5]);
    const long = { total: 200, moments: [{ ply: 101, grade: 'blunder', name: '' }], names: Array(200).fill('') } as const;
    expect([400, 401, 412, 420].map((x) => plyAt(x, 800, long))).toEqual([101, 101, 103, 105]);
    // Dragging goes through every move on the way.
    expect(plyAt(400, 800, long, 2)).toBe(100);
  });

  test('pulling comes to a moment or over it, and does not leave one twice', () => {
    const over = (from: number, to: number) => passes(from, to, course.moments);
    expect([over(1, 2), over(1, 3), over(3, 1), over(3, 2)]).toEqual([true, true, true, true]);
    expect([over(2, 3), over(2, 1), over(0, 1), over(2, 2)]).toEqual([false, false, false, false]);
  });

  test('its keys', () => {
    const go = (key: string, ply: number) => plyByKey(key, ply, course);
    expect([go('ArrowLeft', 0), go('ArrowLeft', 3), go('ArrowRight', 5), go('Home', 3), go('End', 3)]).toEqual([0, 2, 5, 0, 5]);
    expect([go('PageDown', 0), go('PageDown', 2), go('PageDown', 4), go('PageUp', 4), go('PageUp', 2)]).toEqual([2, 4, 4, 2, 2]);
    expect(go('f', 2)).toBeNull();
  });

  test('a game that is still going on has room at the right, and no press goes past its last move', () => {
    const moves = [{ ply: 1, san: 'e4' }, { ply: 2, san: 'e5' }] as never[];
    const live = courseOfAiGame({ moves, status: 'playing' }, [25, null]);
    expect(live.shares).toHaveLength(2);
    expect(live.total).toBe(60);
    expect(plyAt(590, 600, live)).toBe(2);
    expect(courseOfAiGame({ moves: Array(67).fill(moves[0]) as never[], status: 'playing' }).total).toBe(90);
    expect(courseOfAiGame({ moves, status: 'done' }).total).toBe(2);
  });
});

describe('the puzzles of a set', () => {
  const session = (phase: string | null, index: number) =>
    ({
      set: { puzzles: ['a', 'b', 'c'].map((id) => ({ id })) },
      index,
      puzzle: phase && { phase },
      progress: { results: { a: { firstTry: true }, b: { firstTry: false } } },
    }) as unknown as Parameters<typeof pipsOf>[0];

  test('while one is being solved it says which', () => expect(pipsOf(session('solving', 2))).toEqual({ pips: ['yes', 'no', 'open'], now: 2, count: 'Puzzle 3 of 3' }));
  test('and after it how many went right', () => expect(pipsOf(session('solved', 1)).count).toBe('1 of 2 solved first time'));
  test('a skipped one is not held against anybody', () => {
    const results = { a: { result: 'solved', firstTry: true }, b: { result: 'skipped', firstTry: false } };
    expect(pipsOf({ ...session('solved', 1), progress: { results } as never })).toMatchObject({ pips: ['yes', 'open', 'open'], count: '1 of 1 solved first time' });
  });
  test('a set that is still being made shows what is to come', () => expect(pipsToCome(3)).toEqual({ pips: ['open', 'open', 'open'], now: 0, count: 'Puzzle 1 of 3' }));
  test('a practice without an end shows the last ones and counts on', () => {
    const ids = Array.from({ length: 15 }, (_, index) => `p${index}`);
    const results = Object.fromEntries(ids.slice(0, 14).map((id, index) => [id, { firstTry: index !== 13 }]));
    const endless = { set: { endless: true, puzzles: ids.map((id) => ({ id })) }, index: 14, puzzle: { phase: 'solving' }, progress: { results } } as unknown as Parameters<typeof pipsOf>[0];
    expect(pipsOf(endless)).toEqual({ pips: [...Array(10).fill('yes'), 'no', 'open'], now: 11, count: 'Puzzle 15' });
  });
  test('the set is over', () => expect(pipsOf(session(null, 3))).toMatchObject({ now: -1, count: '1 of 2 solved first time' }));
  test('a set that was solved on another computer has its number, and no puzzle of it looks open', () => {
    const over = session(null, 3);
    expect(pipsOf({ ...over, set: { ...over.set, solved_first_try: 2 }, progress: { results: {} } as never })).toEqual({ pips: [], now: -1, count: '2 of 3 solved first time' });
  });
});

describe('the moves on one line', () => {
  const moves = (...sans: string[]) => sans.map((san) => ({ san })) as never[];
  const words = (start: string, ...sans: string[]) => pliesOf({ start, moves: moves(...sans) }).map(({ number, san }) => `${number ?? ''}${san}`).join(' ');

  test('are numbered from where the line begins', () => {
    expect(words(START_FEN, 'e4', 'e5', 'Nf3')).toBe('1.e4 e5 2.Nf3');
    expect(words('4k3/8/8/8/8/8/8/4K2R b K - 0 18', 'Kd7', 'Kd2', 'Kd6')).toBe('18...Kd7 19.Kd2 Kd6');
  });

  test('only a grade worth a sign gets one', () => {
    const grades = ['best', 'mistake', 'good', 'brilliant'] as const;
    expect(pliesOf({ start: START_FEN, moves: moves('e4', 'f6', 'd4', 'g5') }, (index) => grades[index]!).map((ply) => ply.grade)).toEqual([null, 'mistake', null, 'brilliant']);
  });

  test('before there are any it is a sentence, or nothing while they are on their way', () => {
    expect(sentenceFor(newBoard('b', PLAY))).toBe('Go on, move something. The board is always yours.');
    expect(sentenceFor(newBoard('b', { kind: 'game', ready: false } as Subject))).toBeNull();
    expect(sentenceFor(newBoard('b', { kind: 'puzzles' } as Subject))).toBeNull();
  });
});
