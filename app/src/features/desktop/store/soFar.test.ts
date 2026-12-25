import type { Puzzle, PuzzleSet } from '@/api/types';
import { createPuzzleState } from '@/features/puzzle/puzzleMachine';
import { sessionAt } from '@/features/puzzle/session';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import { controlsOf, type Facts } from '../board/controlTable';
import { overlayOf } from '../board/overlay';
import { saidOn } from '../board/said';
import { pillWords } from '../shell/pillWords';
import { boardForCoach } from './forCoach';
import { canStep, go, shownFen, step } from './line';
import { START_FEN, type Board } from './model';
import { canMove, move } from './moves';
import { keptThread } from './persist';
import { isBeforeQuestion, isInGameBefore, movesBefore, ownLine, wholeLine } from './soFar';
import { readMoves } from './stored';
import { actOnPuzzle, isUnsolved, sessionOf, setBoard, withPuzzle } from './subjects';
import { stripOf } from './status';
import { makeThread } from './threads';

// A made-up game in which White has just taken the queen. Stockfish takes back with the king, because the knight has the
// pawn on e5 to guard.
const GAME = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'd2d4', 'd7d6', 'd4e5', 'd6e5'] as const;
const BEFORE = 'r1bqkbnr/ppp2ppp/2n5/4p3/4P3/5N2/PPP2PPP/RNBQKB1R w KQkq - 0 5';
const AFTER = 'r1bQkbnr/ppp2ppp/2n5/4p3/4P3/5N2/PPP2PPP/RNB1KB1R b KQkq - 0 5';

const puzzle = (change: Partial<Puzzle> = {}): Puzzle => ({
  id: 'mine:1:10:safe_move',
  source: 'mine',
  kind: 'safe_move',
  flavour: 'safe_move',
  fen: AFTER,
  orientation: 'black',
  lead_in: { uci: 'd1d8', san: 'Qxd8+' },
  fen_before_lead_in: BEFORE,
  game_so_far: { start_fen: START_FEN, moves: GAME },
  solution: [],
  acceptable: [{ uci: 'e8d8', san: 'Kxd8', win: 46 }],
  played: { uci: 'c6d8', san: 'Nxd8', loss: 0.16 },
  refutation: [],
  themes: ['opening'],
  rating: null,
  opening: null,
  phase: 'opening',
  cluster: null,
  game: { id: '1', url: null, ended_at: '2026-11-12T10:41:00Z', opponent: 'example_friend', opponent_rating: 1150, my_color: 'black', move_no: 5 },
  brilliant: null,
  explanation: '',
  ...change,
});
const setWith = (one: Puzzle): PuzzleSet => ({ id: 'set_1', title: 'Free pieces', rationale: '', created_at: '2026-12-24T04:01:25Z', count: 1, attempted: 0, solved_first_try: 0, puzzles: [one] }) as unknown as PuzzleSet;
const opened = (one = puzzle()): Board => withPuzzle(setBoard('b1', 'set_1'), sessionAt({ set: setWith(one), progress: EMPTY_PROGRESS }, 0, 0));
const asked = (one = puzzle()): Board => actOnPuzzle(opened(one), { type: 'lead_in_played', now: 1 });
const factsAt = (board: Board): Facts => ({ phase: null, follows: null, back: null, can: { back: canStep(board, -1), on: canStep(board, 1) }, over: false, graded: false, slips: false, playing: false, gone: false, failed: false, down: false });
const buttons = (board: Board) => {
  const { left, right } = controlsOf(board, factsAt(board));
  return [...left, ...right].map(({ act }) => act);
};

test('the player steps back from the question to the first move of the game, and on to the question again', () => {
  let board = asked();
  expect(shownFen(board)).toBe(AFTER);
  expect(movesBefore(board)).toBe(8);
  const seen: string[] = [];
  while (canStep(board, -1)) {
    board = step(board, -1);
    seen.push(shownFen(board));
  }
  expect(seen).toHaveLength(9);
  expect(seen[0]).toBe(BEFORE);
  expect(seen.at(-1)).toBe(START_FEN);
  while (canStep(board, 1)) board = step(board, 1);
  expect(shownFen(board)).toBe(AFTER);
  expect(canMove(board)).toBe(true);
});

test('to look back is no mistake and gives nothing away, and nothing after the question is there', () => {
  const board = go(asked(), 3);
  expect(isInGameBefore(board)).toBe(true);
  expect(isBeforeQuestion(board)).toBe(true);
  expect(sessionOf(board)!.puzzle).toMatchObject({ phase: 'solving', mistakes: 0, hints: 0, revealed: false, wrongMoves: [] });
  expect(isUnsolved(board)).toBe(true);
  expect(board.line.moves).toHaveLength(9);
  expect(JSON.stringify(board.line)).not.toContain('Nxd8');
  // No move is taken for an answer there.
  expect(canMove(board)).toBe(false);
  expect(move(board, 'g8f6', 2)).toBe(board);
});

test('who does not see the board hears that the puzzle begins, however long the game before it was', () => {
  expect(saidOn(asked(), stripOf(asked())).news).toMatch(/^Puzzle 1\. White, queen takes d8/);
});

test('a hint is for the question, and is not drawn on another position', () => {
  const hinted = actOnPuzzle(asked(), { type: 'hint' });
  const squares = (board: Board) => overlayOf(board, { fen: shownFen(board), engine: [], review: null, label: null } as unknown as Parameters<typeof overlayOf>[1]).squares;
  expect(squares(hinted)).toEqual(['e8']);
  expect(squares(step(hinted, -1))).toEqual([]);
  expect(squares(go(hinted, 9))).toEqual(['e8']);
});

test('the bar has the step back at the question, and at an earlier move the steps and the way back to it', () => {
  const board = asked();
  expect(buttons(board)).toEqual(['back', 'hint', 'show']);
  const earlier = go(board, 5);
  expect(buttons(earlier)).toEqual(['start', 'back', 'on', 'end', 'now']);
  const row = controlsOf(earlier, factsAt(earlier));
  expect(row.right[0]).toMatchObject({ label: 'Back to the puzzle', look: 'ink' });
  expect(pillWords(earlier, stripOf(earlier), [...row.left, ...row.right])).toMatchObject({ kind: 'move', number: '3.', san: 'd4' });
  expect(pillWords(go(board, 0), stripOf(go(board, 0)), [...row.left, ...row.right])).toEqual({ kind: 'start' });
  // The question asks what it always asked.
  expect(pillWords(board, stripOf(board), controlsOf(board, factsAt(board)).left)).toMatchObject({ kind: 'words', text: 'Black to play' });
});

test('a move in the puzzle comes after those of the game, and the player who has solved it can go through all of it', () => {
  const solved = move(asked(), 'e8d8', 2);
  expect(sessionOf(solved)!.puzzle!.phase).toBe('solved');
  expect(solved.line.moves.map(({ san }) => san).slice(-3)).toEqual(['dxe5', 'Qxd8+', 'Kxd8']);
  expect(solved.line.cursor).toBe(10);
  expect(buttons(go(solved, 2))).toEqual(['start', 'back', 'on', 'end', 'again']);
});

test.each([
  ['of the library', { source: 'lichess', game: null, game_so_far: null }],
  ['from a server that does not say', { game_so_far: undefined }],
  ['whose game leads somewhere else', { game_so_far: { start_fen: START_FEN, moves: GAME.slice(0, 6) } }],
  ['whose game has a move that cannot be', { game_so_far: { start_fen: START_FEN, moves: ['e2e4', 'e2e4'] } }],
] as [string, Partial<Puzzle>][])('a puzzle %s has only its lead-in', (_, change) => {
  const board = asked(puzzle(change));
  expect(board.line).toMatchObject({ start: BEFORE, cursor: 1 });
  expect(board.line.moves.map(({ san }) => san)).toEqual(['Qxd8+']);
  expect(ownLine(board)).toBe(board.line);
});

test('what is written down is the puzzle alone, and it begins with its own position until the set is here', () => {
  const board = asked();
  const thread = makeThread('t1', 'blue', [board]);
  const [kept] = keptThread(thread).boards;
  expect(kept!.line).toMatchObject({ start: BEFORE, cursor: 1 });
  expect(kept!.line.moves).toHaveLength(1);
  expect(readMoves(JSON.parse(JSON.stringify(kept!.line)), JSON.parse(JSON.stringify(kept!.subject)))).toEqual({ start: BEFORE, moves: [], cursor: 0 });
});

test('the coach hears of the game before only when the player is in it', () => {
  const board = asked();
  expect(boardForCoach(board)).toMatchObject({ mode: 'puzzle', fen: AFTER, start_fen: BEFORE, moves: [{ uci: 'd1d8' }] });
  const back = boardForCoach(go(board, 5));
  expect(back).toMatchObject({ mode: 'puzzle', start_fen: START_FEN, puzzle: { status: 'solving' } });
  expect(back.fen).toBe(shownFen(go(board, 5)));
  expect(back.moves.map(({ uci }) => uci)).toEqual([...GAME, 'd1d8']);
});

test('the game is played through once for all moves in its puzzle', () => {
  const state = createPuzzleState(puzzle(), 0);
  expect(wholeLine(state).moves[0]).toBe(wholeLine(state).moves[0]);
});
