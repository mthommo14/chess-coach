import type { GameReview } from '@/api/types';

import { newBoard, PLAY, START_FEN, type Line, type Subject } from '../store/model';
import { lineFrom } from '../store/line';
import { AGAINST, positionBoard } from '../store/play';
import { pliesOf, sentenceFor } from './plies';
import { chaptersOf, courseOfAiGame, courseOfGame, courseOfPlay, hasCourse, passes, plyAt, plyByKey, slotOf, tallyOf, tallyToCome, type Tally } from './slots';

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
  expect(kinds.map((kind) => slotOf({ subject: { kind } as Subject }))).toEqual(['chapters', 'graph', 'graph', 'tally', null, null, null]);
  expect(slotOf({ subject: { kind: 'puzzles', count: 1 } as Subject })).toBeNull();
  // A game that was played here gets its graph with its end.
  expect(slotOf({ subject: { kind: 'play' } as Subject }, true)).toBe('graph');
});

test('a game that Stockfish has not looked at keeps no place for a graph, and one that is still being read does', () => {
  const game = (ready: boolean, moments: readonly number[] | null) => ({ subject: { kind: 'game', ready, moments } as Subject });
  const review = (count: number) => ({ moves: Array.from({ length: count }) as GameReview['moves'] });
  expect(hasCourse(game(false, null), null)).toBe(true);
  expect([hasCourse(game(false, null), review(0)), hasCourse(game(true, null), null)]).toEqual([false, false]);
  // It has been looked at, and there was nothing in it to stop at.
  expect(hasCourse(game(true, []), null)).toBe(true);
  expect(hasCourse(game(true, null), review(1))).toBe(true);
  expect(hasCourse({ subject: { kind: 'play' } as Subject }, null)).toBe(true);
});

describe('the course of a game that was played here', () => {
  const line = lineFrom(START_FEN, ['f2f3', 'e7e5', 'g2g4', 'd8h4'].map((uci) => ({ uci })), 'me');
  /** `lead`: how many moves led to the game. */
  const courseOf = (played: Line, found: readonly (number | null)[], first: number | null = null, lead = 0) => courseOfPlay({ subject: { ...PLAY, lead }, line: played }, found, first);
  test('comes from the left, as far as it is known', () => {
    const course = courseOf(line, [-20, 10, null, -10_000]);
    expect([course.shares.length, course.total, course.moments, course.names]).toEqual([3, 4, [], ['1.f3', '1...e5', '2.g4', '2...Qh4#']]);
  });
  test('and once it is whole it has the move that gave the most away', () => {
    expect(courseOf(line, [-60, -50, -9999, -10_000]).moments).toEqual([{ ply: 3, grade: 'blunder', name: '2.g4, where it turned' }]);
    // The same numbers after a start with Black to move are the other side's.
    const black = lineFrom('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', ['f7f6', 'd2d4', 'g7g5'].map((uci) => ({ uci })), 'me');
    expect(courseOf(black, [80, 90, 9999]).moments).toEqual([{ ply: 3, grade: 'blunder', name: '2...g5, where it turned' }]);
  });
  test('of a game that began in the middle of another the first move counts as well, once it is known how it stood there', () => {
    const line = lineFrom('rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2', ['g2g4', 'd8h4'].map((uci) => ({ uci })), 'me');
    expect(courseOf(line, [-9999, -10_000]).moments).toEqual([]);
    const course = courseOf(line, [-9999, -10_000], -50);
    expect(course.moments).toEqual([{ ply: 1, grade: 'blunder', name: '2.g4, where it turned' }]);
    expect(course.shares[0]).toBeLessThan(50);
  });
  test('the good move of a puzzle that led to the game is not where it turned, whatever it lost', () => {
    const line = lineFrom('rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2', ['e2e4', 'd7d5', 'g2g4', 'd8h4'].map((uci) => ({ uci })), 'me');
    expect(courseOf(line, [-250, -250, -260, -250], 400, 1).moments).toEqual([]);
    expect(courseOf(line, [-250, -250, -9999, -10_000], 800, 1).moments).toEqual([{ ply: 3, grade: 'blunder', name: '3.g4, where it turned' }]);
  });
  test('a game in which nobody gave much away has none', () => expect(courseOf(line, [10, 20, 0, 15]).moments).toEqual([]));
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
    expect(course.shares.map(Math.round)).toEqual([50, 53, 61, 60, 100, 100]);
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
    const live = courseOfAiGame({ start_fen: START_FEN, moves, status: 'playing' }, [25, null]);
    expect(live.shares).toHaveLength(2);
    expect(live.total).toBe(60);
    expect(plyAt(590, 600, live)).toBe(2);
    expect(courseOfAiGame({ start_fen: START_FEN, moves: Array(67).fill(moves[0]) as never[], status: 'playing' }).total).toBe(90);
    expect(courseOfAiGame({ start_fen: START_FEN, moves, status: 'done' }).total).toBe(2);
  });

  test('a game between AIs that began from a position counts its moves from there', () => {
    const moves = [{ ply: 1, san: 'Kf7', label: 'Blunder' }, { ply: 2, san: 'Rd7+' }, { ply: 3, san: 'Ke6' }] as never[];
    const { names, moments } = courseOfAiGame({ start_fen: '6k1/6pp/8/8/8/8/5PPP/3R2K1 b - - 0 34', moves, status: 'done' });
    expect(names).toEqual(['34...Kf7', '35.Rd7+', '35...Ke6']);
    expect(moments).toMatchObject([{ ply: 1, name: '34...Kf7, blunder' }]);
  });
});

describe('the puzzles of a set', () => {
  const session = (phase: string | null, index: number) =>
    ({
      set: {
        puzzles: [
          { id: 'a', rating: 1450, game: null },
          { id: 'b', rating: null, game: { id: 'g' } },
          { id: 'c', rating: 1520, game: null },
          { id: 'd', rating: 1600, game: null },
        ],
      },
      index,
      puzzle: phase && { phase },
      progress: { results: { a: { result: 'solved', firstTry: true }, b: { result: 'solved', firstTry: false } } },
    }) as unknown as Parameters<typeof tallyOf>[0];
  const went = ({ rows }: Tally) => rows.map((row) => row.went);

  test('each has its number, its rating and how it went, and those that nobody has come to yet cannot be opened', () => {
    expect(tallyOf(session('solving', 2))).toEqual({
      rows: [
        { number: 1, about: '1450', went: 'yes', reached: true },
        { number: 2, about: 'Your game', went: 'no', reached: true },
        { number: 3, about: '1520', went: null, reached: true },
        { number: 4, about: '1600', went: null, reached: false },
      ],
      now: 2,
      count: 'Puzzle 3 of 4',
    });
  });
  test('and after one it says how many went right', () => expect(tallyOf(session('solved', 1)).count).toBe('1 of 2 solved first time'));
  test('a skipped one is not held against anybody', () => {
    const results = { a: { result: 'solved', firstTry: true }, b: { result: 'skipped', firstTry: false } };
    const tally = tallyOf({ ...session('solved', 1), progress: { results } as never });
    expect(went(tally)).toEqual(['yes', 'skipped', null, null]);
    expect(tally.count).toBe('1 of 1 solved first time');
  });
  test('a set that is still being made has its rows already', () => {
    const tally = tallyToCome(2);
    expect(tally).toEqual({ rows: [{ number: 1, about: '', went: null, reached: true }, { number: 2, about: '', went: null, reached: false }], now: 0, count: 'Puzzle 1 of 2' });
    // One that is read again stands at the puzzle where it was left.
    expect(tallyToCome(4, 2)).toMatchObject({ now: 2, count: 'Puzzle 3 of 4' });
  });
  test('a practice without an end has all that there were and counts on', () => {
    const ids = Array.from({ length: 15 }, (_, index) => `p${index}`);
    const results = Object.fromEntries(ids.slice(0, 14).map((id, index) => [id, { result: 'solved', firstTry: index !== 13 }]));
    const endless = { set: { endless: true, puzzles: ids.map((id) => ({ id, rating: 1500, game: null })) }, index: 14, puzzle: { phase: 'solving' }, progress: { results } } as unknown as Parameters<typeof tallyOf>[0];
    const tally = tallyOf(endless);
    expect(went(tally)).toEqual([...Array(13).fill('yes'), 'no', null]);
    expect(tally).toMatchObject({ now: 14, count: 'Puzzle 15' });
  });
  test('one that ended with another good move is told apart from a solved one and from a missed one', () => {
    const results = { a: { result: 'solved', firstTry: true }, b: { result: 'good', firstTry: false } };
    const tally = tallyOf({ ...session('good', 1), progress: { results } as never });
    expect(tally.rows.slice(0, 2).map(({ went }) => went)).toEqual(['yes', 'good']);
    expect(tally.count).toBe('1 of 1 solved first time');
  });
  test('the set is over', () => expect(tallyOf(session(null, 4))).toMatchObject({ now: -1, count: '1 of 2 solved first time' }));
  test('a set that was solved on another computer has its number, and no puzzle of it looks open', () => {
    const over = session(null, 4);
    const elsewhere = (counts: object) => tallyOf({ ...over, set: { ...over.set, ...counts }, progress: { results: {} } as never });
    expect(elsewhere({ solved_first_try: 2 })).toEqual({ rows: [], now: -1, count: '2 of 4 solved first time' });
    expect(elsewhere({ solved_first_try: 2, good: 1 }).count).toBe('2 of 3 solved first time');
    expect(elsewhere({ solved_first_try: 0, good: 4 }).count).toBe('A good move in all of them');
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
    // Mate, stalemate, and two kings alone.
    for (const fen of ['R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1', '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', '4k3/8/8/8/8/8/8/4K3 w - - 0 1']) expect(sentenceFor(positionBoard('b', fen))).toBe('The game is over.');
    // Stockfish begins, as in a game that goes on from a puzzle.
    const theirs = positionBoard('b', '4k3/8/8/8/8/8/4P3/4K3 b - - 0 1', { side: 'white', opponent: 'near', subject: { ...PLAY, label: AGAINST } });
    expect(sentenceFor(theirs)).toBe('The first move is on its way.');
    expect(sentenceFor(newBoard('b', { kind: 'game', ready: false } as Subject))).toBeNull();
    expect(sentenceFor(newBoard('b', { kind: 'puzzles' } as Subject))).toBeNull();
  });
});
