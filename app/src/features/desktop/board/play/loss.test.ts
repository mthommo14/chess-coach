import { Chess } from 'chess.js';

import type { TranscriptItem } from '@/features/chat/chatReducer';

import type { EngineState } from '../../engine/engine';
import { go } from '../../store/line';
import type { Board } from '../../store/model';
import { engineMove, gameFrom, playFen, playMove, takeBack, warn } from '../../store/play';
import { freshClock } from './clock';
import { isLoss, lossOf, lossOffers, lossWords, type Loss } from './loss';
import { riskOf } from './risk';

/** A game against Stockfish with these moves, the player's and its answers in turn. */
function game(sans: string, from = gameFrom('b', { color: 'white', level: 4 })): Board {
  const chess = new Chess(from.line.start);
  return sans.split(' ').reduce((board, san) => {
    const { lan, color } = chess.move(san);
    return (color === 'w') === (board.side === 'white') ? playMove(board, lan, 0) : engineMove(board, playFen(board), lan, 4);
  }, from);
}
/** The queen goes for a pawn that the king guards. */
const QUEEN = 'e4 e6 Qh5 d5 Qxf7+ Kxf7';

test('a queen that was put where it can be taken', () => {
  const loss = lossOf(game(QUEEN))!;
  expect(loss).toMatchObject({ piece: 'q', square: 'f7', got: 'p' });
  expect(lossWords(loss)).toBe('Your queen on f7 was taken, and you got a pawn for it.');
});

test('a piece that was attacked and left alone, for nothing', () => {
  const black = gameFrom('b', { color: 'black', level: 4 });
  expect(lossWords(lossOf(game('e4 Nf6 e5 a6 exf6', black))!)).toBe('Your knight on f6 was taken.');
});

test('a swap, a pawn and a piece that Stockfish left alone are no loss', () => {
  expect(lossOf(game('e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6'))).toBeNull();
  expect(lossOf(game('e4 d5 a3 dxe4'))).toBeNull();
  expect(lossOf(game('e4 e6 Qh5 d5 Qxf7+'))).toBeNull();
  expect(lossOf(game('e4 e6 Qh5 g6 Qxg6 a6'))).toBeNull();
});

test('it is gone with the next move, and while somebody looks back', () => {
  const board = game(QUEEN);
  expect(lossOf(playMove(board, 'a2a3', 0))).toBeNull();
  expect(lossOf(go(board, 2))).toBeNull();
});

test('never by the clock, and not for who was warned and left it', () => {
  expect(lossOf(game(QUEEN, gameFrom('b', { color: 'white', level: 4, clock: freshClock({ base: 300_000, add: 0 }) })))).toBeNull();
  const before = game('e4 e6 Qh5 d5');
  const moved = playMove(before, 'h5f7', 0);
  const warned = warn(moved, playFen(moved), riskOf(playFen(before), 'h5f7')!);
  expect(lossOf(engineMove({ ...warned, subject: { ...warned.subject, warning: null } as Board['subject'] }, playFen(warned), 'e8f7', 4))).toBeNull();
});

test('who took the move back after a warning is told of the piece they lose with the next one', () => {
  const before = game('e4 e6 Qh5 d5');
  const moved = playMove(before, 'h5f7', 0);
  const back = takeBack(warn(moved, playFen(moved), riskOf(playFen(before), 'h5f7')!));
  const next = playMove(back, 'h5d5', 0);
  expect(lossOf(engineMove(next, playFen(next), 'e6d5', 4))).toMatchObject({ piece: 'q', square: 'd5', got: 'p' });
});

describe('Stockfish has the last word', () => {
  const at = { before: 'before', now: 'now' };
  const state = (was: number | null, is: number | null, depth = 14): EngineState => ({
    status: 'ready',
    found: new Map(
      Object.entries({ before: was, now: is }).flatMap(([fen, cp]) => (cp === null ? [] : [[`1 ${fen}`, { fen, cp, depth, finished: 0, lines: [{ cp, moves: [] }] }] as const])),
    ),
  });

  test('it costs two pawns at least, for either side', () => {
    expect(isLoss(at, 'white', state(40, -700), 1)).toBe(true);
    expect(isLoss(at, 'white', state(40, -100), 1)).toBe(false);
    expect(isLoss(at, 'black', state(-40, 700), 1)).toBe(true);
    // Who has given it for a mate, or was lost before, lost nothing now.
    expect(isLoss(at, 'white', state(40, 9990), 1)).toBe(false);
    expect(isLoss(at, 'white', state(-900, -950), 1)).toBe(false);
  });

  test('who moved before it had looked is behind in any case', () => {
    expect(isLoss(at, 'white', state(null, -700), 1)).toBe(true);
    expect(isLoss(at, 'white', state(null, 20), 1)).toBe(false);
  });

  test('nothing is said before it is sure, or when it does not run', () => {
    expect(isLoss(at, 'white', state(40, null), 1)).toBe(false);
    expect(isLoss(at, 'white', state(40, -700, 8), 1)).toBe(false);
  });
});

test('it can be taken back, asked about once, and turned off', () => {
  const loss = lossOf(game(QUEEN)) as Loss;
  const labels = (items: readonly TranscriptItem[], near: boolean) => lossOffers(loss, items, near)!.options.map(({ label }) => label);
  expect(labels([], true)).toEqual(['Take it back', 'Why?', 'Stop telling me']);
  const why = lossOffers(loss, [], true)!.options[1]!;
  expect(why).toMatchObject({ message: 'Why did I lose my queen?' });
  expect(why.act).toBeUndefined();
  const asked: readonly TranscriptItem[] = [{ kind: 'user', id: 'u', text: why.message, createdAt: '' }];
  expect(labels(asked, true)).toEqual(['Take it back', 'Stop telling me']);
  expect(lossOffers(null, [], true)).toBeNull();
  // The bar beside the board has "Take it back" already, and has said what was lost.
  expect(labels([], false)).toEqual(['Why did I lose my queen?', 'Stop telling me']);
  expect(labels(asked, false)).toEqual(['Stop telling me']);
});
