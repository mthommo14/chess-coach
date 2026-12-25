import type { Puzzle, PuzzleSet } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../../dev/fixtures/puzzles.json';

import { FULL_DEPTH, STEP_DEPTH, type Analysis, type EngineState } from '../engine/engine';
import { chanceOf } from '../format';
import { startTrial } from '../store/layers';
import { lineFrom, shownFen, step } from '../store/line';
import { freeBoard, START_FEN, type Board } from '../store/model';
import { move } from '../store/moves';
import { actOnPuzzle, playOn, sessionOf, setBoard, setLoaded } from '../store/subjects';
import { evaluationOf, looksFor } from './evaluation';
import { giveNumbers, isUnnumbered, isWeighing, toWeigh, weigh } from './weigh';

const FORK = (fixtures as unknown as Puzzle[]).find((one) => one.id === 'mine:143211223344:21:missed_chance')!; // White: Ne7+ Kh8 Nxc8
const load = (puzzle: Puzzle) => setLoaded(setBoard('p', 's1'), { id: 's1', title: '', count: 1, attempted: 0, puzzles: [puzzle] } as unknown as PuzzleSet, EMPTY_PROGRESS, 0);
const opened = () => actOnPuzzle(load(FORK), { type: 'lead_in_played', now: 0 });
const tried = () => move(opened(), 'd5f6', 0);
const stateOf = (board: ReturnType<typeof opened>) => sessionOf(board)!.puzzle!;

/** What Stockfish has seen: White's score in pawns, and how deep it has looked. It has finished what it looked at in full. */
const seen = (...all: readonly (readonly [fen: string, pawns: number, depth?: number])[]): EngineState => ({
  status: 'ready',
  found: new Map(all.map(([fen, pawns, depth = FULL_DEPTH]): [string, Analysis] => {
    const cp = Math.round(pawns * 100);
    return [`1 ${fen}`, { fen, cp, depth, finished: depth === FULL_DEPTH ? depth : 0, lines: [{ cp, moves: ['g7f6'] }] }];
  })),
});
const [BEFORE, QUESTION] = [FORK.fen_before_lead_in!, FORK.fen];
const AFTER = stateOf(tried()).fen;
/** So long the move has been on the board. */
const settled = (engine: EngineState, waited = 600) => stateOf(weigh(tried(), engine, 1, waited, 9));

test('the puzzle and the position before it are looked at while the player thinks, and a move of theirs comes first', () => {
  expect(toWeigh(opened())).toEqual([QUESTION, BEFORE]);
  expect(toWeigh(tried())).toEqual([AFTER, QUESTION, BEFORE]);
  expect(isWeighing(opened())).toBe(false);
  expect(isWeighing(tried())).toBe(true);
  // A short look at each of them comes before a deep one at any.
  const asked = (board: ReturnType<typeof opened>, engine: boolean) => {
    const all = looksFor([{ board, review: null }], { engine, lines: 1 }).map(({ fen, depth }) => `${depth} ${fen}`);
    return all.filter((one, at) => all.indexOf(one) === at);
  };
  const [short, deep] = [STEP_DEPTH, FULL_DEPTH].map((depth) => (fen: string) => `${depth} ${fen}`) as [(fen: string) => string, (fen: string) => string];
  expect(asked(opened(), true)).toEqual([QUESTION, BEFORE].map(short).concat([QUESTION, BEFORE].map(deep)));
  expect(asked(tried(), true)).toEqual([AFTER, QUESTION, BEFORE].map(short).concat([AFTER, QUESTION, BEFORE].map(deep)));
  // It is there for the rules, so also for who does not want to see what Stockfish thinks.
  expect(asked(opened(), false)).toEqual(asked(opened(), true));
});

test('while a move is weighed nothing goes before what settles it, also when the player steps back or has another board beside it', () => {
  // A puzzle out of a game, whose earlier moves can be gone back through: 1.e4 e5 2.Qh5 Nf6, and now 3.Qxe5+.
  const game = ['e2e4', 'e7e5', 'd1h5', 'g8f6'];
  const [, early, before, question] = lineFrom(START_FEN, game.map((uci) => ({ uci })), 'puzzle').moves.map(({ fen }) => fen) as [string, string, string, string];
  const puzzle = { ...FORK, fen: question, fen_before_lead_in: before, lead_in: { uci: 'g8f6', san: 'Nf6' }, solution: [{ uci: 'h5e5', san: 'Qxe5+' }], game_so_far: { start_fen: START_FEN, moves: game.slice(0, 3) } } as unknown as Puzzle;
  const weighed = move(actOnPuzzle(load(puzzle), { type: 'lead_in_played', now: 0 }), 'h5f3', 0);
  const three = [stateOf(weighed).fen, question, before];
  const [short, deep] = [STEP_DEPTH, FULL_DEPTH].map((depth) => three.map((fen) => `${depth} ${fen}`)) as [string[], string[]];
  const looks = (engine: boolean, ...table: readonly Board[]) => looksFor(table.map((board) => ({ board, review: null })), { engine, lines: 1 }).map(({ fen, depth }) => `${depth} ${fen}`);
  const back = step(weighed, -3);
  expect(shownFen(back)).toBe(early);
  expect(looks(true, back)).toEqual([...short, `${FULL_DEPTH} ${early}`, ...deep]);
  expect(looks(false, back)).toEqual([...short, ...deep]);
  expect(looks(true, weighed)).toEqual([...short, ...deep]);
  expect(looks(true, weighed, freeBoard('f'))).toEqual([...short, `${FULL_DEPTH} ${START_FEN}`, ...deep]);
});

test('nothing is looked at for a puzzle that is over, or whose answer is told', () => {
  expect(toWeigh(actOnPuzzle(opened(), { type: 'skip', now: 1 }))).toEqual([]);
  expect(toWeigh(actOnPuzzle(opened(), { type: 'told' }))).toEqual([]);
  expect(toWeigh(startTrial(opened()))).toEqual([]);
});

test('a move made after the answer was told is weighed like any other, also with the engine off', () => {
  const after = move(actOnPuzzle(opened(), { type: 'told' }), 'd5f6', 0);
  expect(stateOf(after)).toMatchObject({ phase: 'weighing', revealed: true });
  const short = looksFor([{ board: after, review: null }], { engine: false, lines: 1 }).filter(({ depth }) => depth === STEP_DEPTH);
  expect(short.map(({ fen }) => fen)).toEqual([AFTER, QUESTION, BEFORE]);
});

test('the chances are those that the board tells, for the side that solves', () => {
  const { chances, reply } = settled(seen([BEFORE, 0.2], [QUESTION, 5], [AFTER, 1.5])).other!;
  expect(chances).toEqual({ before: chanceOf(20).white, best: chanceOf(500).white, after: chanceOf(150).white });
  expect(reply).toBe('g7f6');
  const black = { ...FORK, orientation: 'black', fen: 'r1q3k1/pp3ppp/3p1n2/3Np3/4P1b1/3P1N2/PPP2PPP/R2Q1RK1 b - - 4 11', lead_in: null, fen_before_lead_in: null, solution: [{ uci: 'f6d5', san: 'Nxd5' }] } as Puzzle;
  const other = move(load(black), 'c8d7', 0);
  const result = stateOf(weigh(other, seen([black.fen, -3], [stateOf(other).fen, 0.4]), 1, 600, 9)).wrongMoves[0]!.chances!;
  // Without a move that led there, it is the puzzle itself that the player had.
  expect(result).toEqual({ before: chanceOf(-300).black, best: chanceOf(-300).black, after: chanceOf(40).black });
});

test('the bar beside the board says the same number as the words, whatever Stockfish comes to after that', () => {
  const weighed = weigh(tried(), seen([BEFORE, 0.2], [QUESTION, 5], [AFTER, 1.5]), 1, 600, 9);
  const white = (board: ReturnType<typeof opened>, engine: EngineState) => chanceOf(evaluationOf(board, engine, null, 1).cp!).white;
  const deeper = seen([BEFORE, 0.4], [QUESTION, 4.7], [AFTER, 1.8]);
  expect(stateOf(weighed).other!.chances!.after).toBe(63);
  expect([white(weighed, deeper), white(weighed, seen())]).toEqual([63, 63]);
  // Also in the game that goes on from there, and in the question once the move is taken back.
  expect(white(playOn(actOnPuzzle(weighed, { type: 'keep', now: 9 }), 'g'), deeper)).toBe(63);
  const again = actOnPuzzle(weighed, { type: 'better' });
  expect(white(again, deeper)).toBe(86);
  expect(white(step(again, -1), deeper)).toBe(52);
  // Another move is another position, and has its own.
  const other = move(again, 'd5c7', 0);
  expect(white(other, seen([stateOf(other).fen, -3]))).toBe(chanceOf(-300).white);
  // A mate has its own words.
  const mate = seen([BEFORE, 0], [QUESTION, 5], [AFTER, 99.97]);
  expect(evaluationOf(weigh(tried(), mate, 1, 600, 9), mate, null, 1).cp).toBe(9997);
});

test('what comes of it: as good as the answer, good enough, or bad', () => {
  expect(settled(seen([BEFORE, 0], [QUESTION, 5], [AFTER, 4.9])).phase).toBe('solved');
  expect(settled(seen([BEFORE, 0], [QUESTION, 5], [AFTER, 1])).phase).toBe('choosing');
  expect(settled(seen([BEFORE, 0], [QUESTION, 5], [AFTER, -2])).phase).toBe('refuted');
});

test('a good move is settled on a short look, and told no numbers but those of the full one', () => {
  const short = seen([BEFORE, 0, 14], [QUESTION, 5, 14], [AFTER, 1.7, 14]);
  const settled = weigh(tried(), short, 1, 600, 9);
  expect(stateOf(settled)).toMatchObject({ phase: 'choosing', other: { chances: { after: 65, rough: true } } });
  // Until then the bar goes with Stockfish, and all three are looked at to the end, also with the engine off.
  const white = (board: ReturnType<typeof opened>, engine: EngineState) => chanceOf(evaluationOf(board, engine, null, 1).cp!).white;
  expect(white(settled, seen([AFTER, 0.9, 16]))).toBe(chanceOf(90).white);
  expect(isUnnumbered(settled)).toBe(true);
  const asked = looksFor([{ board: settled, review: null }], { engine: false, lines: 1 }).filter(({ depth }) => depth === FULL_DEPTH);
  expect(asked.map(({ fen }) => fen)).toEqual([AFTER, QUESTION, BEFORE]);
  // One of them is not done.
  expect(giveNumbers(settled, seen([BEFORE, 0.1], [QUESTION, 4.6], [AFTER, 0.5, 17]), 1)).toBe(settled);
  const full = seen([BEFORE, 0.1], [QUESTION, 4.6], [AFTER, 0.5]);
  const told = giveNumbers(settled, full, 1);
  expect(stateOf(told).other!.chances).toEqual({ before: chanceOf(10).white, best: chanceOf(460).white, after: chanceOf(50).white, called: 'Good move' });
  expect([isUnnumbered(told), toWeigh(told)]).toEqual([false, []]);
  // From then on that is the number, here and in the bar.
  const other = seen([BEFORE, 0], [QUESTION, 5], [AFTER, 1.7]);
  expect(giveNumbers(told, other, 1)).toBe(told);
  expect(white(told, other)).toBe(chanceOf(50).white);
  // What is bad has its numbers at once, and so has what was looked at in full before it was played.
  const bad = weigh(tried(), seen([BEFORE, 0, 14], [QUESTION, 5, 14], [AFTER, -4, 14]), 1, 600, 9);
  expect(stateOf(bad).wrongMoves[0]!.chances).toEqual({ before: 50, best: 86, after: chanceOf(-400).white });
  expect(isUnnumbered(weigh(tried(), full, 1, 600, 9))).toBe(false);
});

test('it waits until the move is seen to arrive, and then no longer than the answer can still change', () => {
  const all = seen([BEFORE, 0], [QUESTION, 5], [AFTER, 1]);
  expect(settled(all, 100).phase).toBe('weighing');
  expect(settled(all, 500).phase).toBe('choosing');
  // 59%, far from the 50% it was and from the 86% it could be.
  expect(settled(seen([BEFORE, 0], [QUESTION, 5], [AFTER, 1, 14]), 500).phase).toBe('choosing');
  expect(settled(seen([BEFORE, 0, 14], [QUESTION, 5, 14], [AFTER, -4, 14]), 500).phase).toBe('refuted');
  // 46% is good and 43% is not, and that it is as good as the answer is only said for sure.
  for (const [pawns, phase] of [[-0.4, 'choosing'], [-0.8, 'refuted'], [4.9, 'solved']] as const) {
    const near = seen([BEFORE, 0], [QUESTION, 5], [AFTER, pawns, 14]);
    expect([500, 2400, 2500].map((waited) => settled(near, waited).phase)).toEqual(['weighing', 'weighing', phase]);
  }
  const little = seen([BEFORE, 0], [QUESTION, 5], [AFTER, 1, 10]);
  expect(settled(little, 7900).phase).toBe('weighing');
  expect(settled(little, 8000).phase).toBe('choosing');
});

test('where nobody can say what the move does, only the answer counts', () => {
  const lost = settled({ status: 'failed', found: new Map() }, 0);
  expect(lost).toMatchObject({ phase: 'refuted', mistakes: 1 });
  expect(lost.other!.chances).toBeUndefined();
  expect(settled(seen(), 7900).phase).toBe('weighing');
  expect(settled(seen(), 8000)).toMatchObject({ phase: 'refuted', mistakes: 1 });
  // Without the position before it, what the puzzle is worth is what they had.
  expect(settled(seen([QUESTION, 5], [AFTER, 1]), 8000).other!.chances).toMatchObject({ before: chanceOf(500).white });
});

test('a move that ends the game in a draw is worth a half, and is not looked at', () => {
  const stuck = { ...FORK, orientation: 'white', fen: '7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', fen_before_lead_in: null, lead_in: null, solution: [{ uci: 'f1f8', san: 'Qf8#' }] } as Puzzle;
  const drawn = move(load(stuck), 'f1f7', 0);
  expect(stateOf(weigh(drawn, seen([stuck.fen, 100]), 1, 600, 9))).toMatchObject({ phase: 'refuted', wrongMoves: [{ uci: 'f1f7', chances: { after: 50 } }] });
});
