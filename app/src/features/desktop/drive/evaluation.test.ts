import type { GameReview } from '@/api/types';

import { overlayOf } from '../board/overlay';
import { FULL_DEPTH, REMEMBERED, STEP_DEPTH, type EngineState } from '../engine/engine';
import { makeShow, startShow, tryMove } from '../store/layers';
import { lineFrom, shownFen } from '../store/line';
import { freeBoard, newBoard, START_FEN, type Board } from '../store/model';
import { gameFrom, resign } from '../store/play';
import { evaluationOf, looksFor, scoresOf, type OnTable } from './evaluation';
import { bestShow } from './shows';

const MOVES = ['e2e4', 'e7e5', 'd1h5', 'g8f6'];
const line = lineFrom(START_FEN, MOVES.map((uci) => ({ uci })), () => 'me');
const fenAfter = (ply: number) => (ply === 0 ? START_FEN : line.moves[ply - 1]!.fen);

const REVIEW = {
  id: 'g1',
  analysed: true,
  depth: 18,
  moves: line.moves.map(({ uci, san }, index) => ({
    ply: index + 1, uci, san, fen_before: fenAfter(index), eval_cp: [30, 40, -20, 250][index], label: index === 3 ? 'Blunder' : 'Good', by: index % 2 ? 'opponent' : 'you',
    comment: index === 3 ? 'Loses the e5 pawn. And more.' : '', best_comment: 'Guards the pawn.',
    reply_line: index === 3 ? [{ uci: 'h5e5', san: 'Qxe5+', says: 'The queen takes the pawn.', attacks: [] }] : [{ uci: 'b8c6', san: 'Nc6', says: null, attacks: [] }],
    best_line: [{ uci: 'b8c6', san: 'Nc6', says: 'You guard it.', attacks: [] }], stop: index === 3,
  })),
} as unknown as GameReview;

const game = (cursor: number): Board => ({ ...newBoard('t', { kind: 'game', id: 'g1', outcome: 'lost', opponent: null, endedAt: null, players: null, ready: true, moments: null, toSee: [] }), line: { ...line, cursor } });
/** The browser's engine, having looked at one position. */
const found = (fen: string, cp: number, move: string): EngineState => ({ status: 'ready', found: new Map([[`1 ${fen}`, { fen, depth: 12, finished: 0, lines: [{ cp, moves: [move] }] }]]) });
/** What is drawn on the board without the engine's arrows. */
const drawn = (board: Board, review: GameReview | null = null) => overlayOf(board, { fen: shownFen(board), review, label: null, engine: [] });
const NOTHING: EngineState = { status: 'ready', found: new Map() };
/** What the engine is asked to look at when this board lies on the table alone. */
const asks = (board: Board, review: GameReview | null, lines: number) => looksFor([{ board, review }], lines);

test('an analysed game shows the numbers kept with it, and asks the engine for nothing', () => {
  const board = game(2);
  expect(evaluationOf(board, NOTHING, REVIEW, 1)).toMatchObject({ cp: 40, depth: 18, status: 'ready' });
  expect(asks(board, REVIEW, 1)).toEqual([]);
});

test('a position the engine has not reached has no score, whatever it found for the one before', () => {
  const tried = tryMove(game(2), 'g1f3');
  expect(evaluationOf(tried, found(fenAfter(2), 99, 'b8c6'), REVIEW, 1)).toMatchObject({ cp: null, lines: [], status: 'thinking' });
  expect(asks(tried, REVIEW, 1)).toMatchObject([{ depth: FULL_DEPTH }]);
});

test('a demonstration shows the scores it brings, and only a step without one is looked at', () => {
  const steps = [{ uci: 'g8f6', san: 'Nf6', says: 'Loses the e5 pawn.', attacks: [], cp: 250 }, { uci: 'h5e5', san: 'Qxe5+', says: 'The queen takes the pawn.', attacks: [], cp: null }];
  const show = makeShow({ kind: 'why', title: '2...Nf6', start: fenAfter(3), startCp: -20, steps }, true);
  const board = startShow(game(4), show);
  expect(evaluationOf(board, NOTHING, REVIEW, 1)).toMatchObject({ cp: -20, depth: null });
  // Only the reply has no number of its own yet.
  expect(asks(board, REVIEW, 1)).toMatchObject([{ fen: show.steps[1]!.fen, depth: STEP_DEPTH }]);
  expect(drawn(board, REVIEW).grade).toBeNull();
});

test('the best move keeps the score the position had', () => {
  expect(bestShow(REVIEW, 4, true)!.steps[0]).toMatchObject({ san: 'Nc6', cp: -20, says: 'Guards the pawn.' });
});

test('two attacks at once are drawn, from the square the piece landed on', () => {
  const show = makeShow({ kind: 'line', title: 'Fork', start: START_FEN, steps: [{ uci: 'g1f3', san: 'Nf3', says: null, attacks: ['g5', 'e5'], cp: 0 }] }, false);
  const board = startShow(game(4), { ...show, at: 1 });
  expect(drawn(board).arrows).toEqual([
    { from: 'f3', to: 'g5', tone: 'neutral' },
    { from: 'f3', to: 'e5', tone: 'neutral' },
  ]);
});

test('what the engine has found for the position on the board is its score', () => {
  const board = tryMove(game(2), 'g1f3');
  const at = evaluationOf(board, found(board.trial!.line.moves[0]!.fen, 10, 'b8c6'), null, 1);
  expect(at).toMatchObject({ cp: 10, depth: 12 });
  expect(at.lines).toEqual([{ cp: 10, moves: [{ uci: 'b8c6', san: 'Nc6' }] }]);
});

test('a finished game has its result for a score', () => {
  const mated: Board = { ...freeBoard('m'), line: { ...lineFrom(START_FEN, ['f2f3', 'e7e5', 'g2g4', 'd8h4'].map((uci) => ({ uci })), () => 'me') } };
  const at = { ...mated, line: { ...mated.line, cursor: 4 } };
  expect(evaluationOf(at, NOTHING, null, 1)).toMatchObject({ cp: -10_000, status: 'over' });
  expect(asks(at, null, 1).map(({ fen }) => fen)).not.toContain(shownFen(at));
  expect(asks({ ...at, opponent: null }, null, 1)).toEqual([]);
});

test('a game that was just played draws its graph before anything else is looked at', () => {
  const over = resign({ ...gameFrom('p', {}), line: { ...line, cursor: 4 } });
  expect(asks(over, null, 1).map(({ fen, depth }) => [fen, depth])).toEqual([...[1, 2, 3, 4].map((ply) => [fenAfter(ply), 12]), [fenAfter(4), FULL_DEPTH]]);
  // Whoever steps back wants to know about the position they are at.
  expect(asks({ ...over, line: { ...line, cursor: 1 } }, null, 1)[0]).toMatchObject({ fen: fenAfter(1), depth: FULL_DEPTH });
  // Nothing is worked out behind the back of somebody who plays, or alone.
  const played = { ...gameFrom('p', {}), line: { ...line, cursor: 4 } };
  for (const one of [played, { ...over, opponent: null }]) expect(asks(one, null, 1)).toHaveLength(1);
});

test('the scores of a game come as they are found, and its last one needs nobody', () => {
  const mated = lineFrom(START_FEN, ['f2f3', 'e7e5', 'g2g4', 'd8h4'].map((uci) => ({ uci })), 'me');
  const board: Board = { ...gameFrom('p', {}), line: mated };
  expect(scoresOf(board, found(mated.moves[0]!.fen, -30, 'e7e5'), 1)).toEqual([-30, null, null, -10_000]);
});

test('with more than one line wanted the engine looks at an analysed game too', () => {
  expect(asks(game(2), REVIEW, 3)).toMatchObject([{ lines: 3, depth: FULL_DEPTH }]);
  expect(evaluationOf(game(2), NOTHING, REVIEW, 3)).toMatchObject({ cp: 40, status: 'ready' });
});

test('a game between AIs that is still going on gets its graph from the engine, after the position on the board', () => {
  const ai = (status: 'playing' | 'done' | 'your_move', mine: 'white' | null = null): Board => ({ ...newBoard('t', { kind: 'ai', id: 'a1', status, mine } as Board['subject']), line: { ...line, cursor: 3 } });
  expect(asks(ai('playing'), null, 1).map(({ fen, depth }) => [fen, depth])).toEqual([[fenAfter(3), FULL_DEPTH], ...[1, 2, 3, 4].map((ply) => [fenAfter(ply), 12])]);
  expect(asks(ai('done'), null, 1)).toHaveLength(1);
  // Whoever plays in it is not told how they stand.
  expect(asks(ai('your_move', 'white'), null, 1).filter(({ depth }) => depth === 12)).toEqual([]);
});

describe('the boards on the table share what the engine looks at', () => {
  /** A game that was given up after so many moves, with one of them on the board. Only its positions count here, and no other game has them. */
  const over = (nth: number, plies: number, cursor: number): OnTable => {
    const moves = Array.from({ length: plies }, (_, ply) => ({ ...line.moves[0]!, fen: START_FEN.replace(/1$/, String(1000 * nth + ply + 1)) }));
    const board = gameFrom(`b${nth}`, {});
    return { board: { ...board, subject: { ...board.subject, resigned: true } as Board['subject'], line: { ...line, moves, cursor } }, review: null };
  };
  const shares = (table: readonly OnTable[], most: number) => {
    const looks = looksFor(table, 1, most);
    return table.map(({ board }) => looks.filter(({ fen }) => board.line.moves.some((move) => move.fen === fen)).length);
  };

  test('and never ask for more than it remembers, however many they are, with the position on each of them among it', () => {
    for (const many of [1, 2, 3, 5]) {
      const table = Array.from({ length: many }, (_, at) => over(at + 1, 400, at % 2 ? 400 : 30));
      const looks = looksFor(table, 1);
      expect(looks.length).toBeLessThanOrEqual(REMEMBERED);
      for (const { board } of table) expect(looks).toContainEqual({ fen: shownFen(board), lines: 1, depth: FULL_DEPTH });
      for (const most of [many, many + 1, 40]) {
        const fewer = looksFor(table, 1, most);
        expect(fewer).toHaveLength(most);
        for (const { board } of table) expect(fewer).toContainEqual({ fen: shownFen(board), lines: 1, depth: FULL_DEPTH });
      }
    }
  });

  test('in equal parts, and what a short game does not need is for the long one', () => {
    expect(shares([over(1, 400, 30), over(2, 400, 30)], 100)).toEqual([50, 50]);
    expect(shares([over(1, 400, 30), over(2, 9, 3)], 100)).toEqual([90, 10]);
    expect(shares([over(1, 9, 3), over(2, 400, 30)], 100)).toEqual([10, 90]);
    expect(shares([over(1, 9, 3), over(2, 9, 3)], 100)).toEqual([10, 10]);
  });

  test('the position on each of them first, then what is around that of the first', () => {
    const [a, b] = [over(1, 4, 2), over(2, 4, 3)];
    const looks = looksFor([a, b], 1);
    const [first, second] = [a, b].map(({ board }) => board.line.moves.map(({ fen }) => fen)) as [string[], string[]];
    expect(looks.map(({ fen }) => fen)).toEqual([first[1], second[2], ...first, ...second]);
  });
});
