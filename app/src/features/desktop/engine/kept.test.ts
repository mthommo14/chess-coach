/** What Stockfish found is there again on the next page, for the positions that were on show. */
import '../../../../dev/fake-page';

import { Engine, type Analysis } from './engine';
import { keepFound, keptFound } from './kept';

const A = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const B = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const STOCKFISH = '/stockfish/stockfish-a.js';
const KEY = 'chess-coach.found.v1';

const found = (fen: string, cp: number): Analysis => ({ fen, cp, depth: 18, finished: 18, lines: [{ cp, moves: ['e2e4', 'e7e5'] }] });
const all = new Map([[`1 ${A}`, found(A, 30)], [`3 ${A}`, found(A, 31)], [`1 ${B}`, found(B, 25)]]);

beforeEach(() => window.localStorage.clear());

test('the next page begins with what was on show, and with nothing that another Stockfish has found', () => {
  keepFound(STOCKFISH, all, [A]);
  expect([...keptFound(STOCKFISH)]).toEqual([...all].slice(0, 2));
  expect(keptFound('/stockfish/stockfish-b.js').size).toBe(0);
  const engine = new Engine(() => ({ onmessage: null, onerror: null, postMessage: () => undefined, terminate: () => undefined }), () => 1000, keptFound(STOCKFISH));
  expect(engine.get().found.get(`1 ${A}`)).toEqual(found(A, 30));
});

test('what was kept and is not as it should be is not there, and the rest of it is', () => {
  const keep = (value: unknown) => window.localStorage.setItem(KEY, JSON.stringify({ by: STOCKFISH, found: value }));
  for (const broken of ['', '{', 'null', '[]', '7', `{"by":"${STOCKFISH}"}`]) {
    window.localStorage.setItem(KEY, broken);
    expect([broken, keptFound(STOCKFISH).size]).toEqual([broken, 0]);
  }
  const good = found(B, 25);
  keep([
    [`1 ${A}`, { ...found(A, 30), lines: [{ cp: 'much', moves: ['e2e4'] }] }],
    [`1 ${A}`, { ...found(A, 30), lines: [{ cp: 30, moves: ['<b>'] }] }],
    [`1 ${A}`, { ...found(A, 30), lines: [] }],
    [`1 ${A}`, found(B, 30)],
    [7, found(A, 30)],
    null,
    [`1 ${B}`, good],
  ]);
  expect([...keptFound(STOCKFISH)]).toEqual([[`1 ${B}`, good]]);
});
