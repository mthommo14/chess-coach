/** The picture of a board has on it what the board has. */
import '../../../../dev/fake-page';

import type { AiGame, GameReview, WrongMoveAnswer } from '@/api/types';

import { setAppearance } from '../appearance';
import { arrowShape } from '../board/arrows';
import { ON_BADGE } from '../board/GradeMark';
import { missKey } from '../drive/data';
import { engine } from '../engine/engine';
import { provide } from '../resource';
import { go, lineFrom, shownFen } from '../store/line';
import { START_FEN, type Board } from '../store/model';
import { positionBoard } from '../store/play';
import { aiBoard, gameBoard, setBoard } from '../store/subjects';
import { pictureOf } from './picture';

const PAINTS = ['--better', '--threat', '--look', '--deep-blunder', '--deep-good', '--deep-good-move', '--deep-great', '--deep-miss'];

/** What was painted on the last canvas: the paths with their colour, the words, and the discs with where they begin. */
let painted: { readonly paths: [string, string][]; readonly words: string[]; readonly discs: string[]; readonly places: [number, number][] };

/** A path that knows what it was made from. */
class FakePath {
  constructor(readonly d = '') {}
  arc() {}
}

beforeAll(() => {
  for (const name of PAINTS) document.documentElement.style.setProperty(name, name.slice(2));
  HTMLImageElement.prototype.decode = async () => undefined;
  globalThis.Path2D = FakePath as unknown as typeof Path2D;
  HTMLCanvasElement.prototype.toBlob = (done) => done(new Blob(['a picture']));
  HTMLCanvasElement.prototype.getContext = (() => {
    painted = { paths: [], words: [], discs: [], places: [] };
    const pen: Record<string, unknown> = {
      stroke: (path?: FakePath) => path && painted.paths.push([String(pen.strokeStyle), path.d]),
      fill: (path?: FakePath) => !path && painted.discs.push(String(pen.fillStyle)),
      fillText: (text: string) => painted.words.push(text),
      translate: (x: number, y: number) => painted.places.push([x, y]),
    };
    return new Proxy(pen, { get: (all, name) => all[String(name)] ?? (() => undefined) });
  }) as never;
  // A Stockfish that finds the same move whatever it is asked.
  globalThis.Worker = class {
    onmessage: ((event: { readonly data: string }) => void) | null = null;
    terminate() {}
    postMessage(message: string) {
      const say = (data: string) => queueMicrotask(() => this.onmessage?.({ data }));
      if (message === 'uci') say('uciok');
      if (message === 'isready') say('readyok');
      if (!message.startsWith('go')) return;
      say('info depth 18 multipv 1 score cp 30 pv d2d4 d7d5');
      say('bestmove d2d4');
    }
  } as unknown as typeof Worker;
});
afterEach(() => setAppearance({ arrows: false }));

const LINE = lineFrom(START_FEN, ['e2e4', 'e7e5', 'd1h5', 'g8f6'].map((uci) => ({ uci })), 'me');
/** Black has just left a pawn alone. */
const REVIEW = {
  id: 'g1', analysed: true, moments: [], start_fen: START_FEN, line: [],
  moves: LINE.moves.map(({ uci, san }, index) => ({
    ply: index + 1, uci, san, by: index % 2 ? 'opponent' : 'you', label: index === 3 ? 'Blunder' : 'Good', mark: null, stop: index === 3,
    best: index === 3 ? 'Nc6' : san, best_line: [{ uci: 'b8c6', san: 'Nc6' }], reply_line: [{ uci: 'h5e5', san: 'Qxe5+' }],
    comment: index === 3 ? 'Loses the pawn to 3.Qxe5+.' : '',
  })),
} as unknown as GameReview;
const game = (cursor: number): Board => ({ ...gameBoard('b', { id: 'g1', outcome: 'won', color: 'white', opponent: 'example_friend', players: null, ended_at: '2026-11-12T03:00:00Z' }), line: { ...LINE, cursor } });

/** The colours that this arrow has in the picture, without its light edge. */
const arrowed = (from: string, to: string) => {
  const { shaft } = arrowShape(from, to, 'white')!;
  return painted.paths.filter(([paint, d]) => d === shaft && PAINTS.includes(`--${paint}`)).map(([paint]) => paint);
};

test('a mistake in a game that was looked at has its arrows and its badge, as on the board', async () => {
  provide('game:g1', REVIEW);
  await pictureOf(game(4));
  expect([arrowed('h5', 'e5'), arrowed('b8', 'c6')]).toEqual([['threat'], ['better']]);
  expect(painted.discs).toContain('deep-blunder');
  expect(painted.words).toContain('??');
  // One move before it there was nothing to point at.
  await pictureOf(game(3));
  expect([arrowed('h5', 'e5'), arrowed('b8', 'c6'), painted.discs]).toEqual([[], [], []]);
});

test('a game between AIs has the badge of the move on the board', async () => {
  provide('ai-game:a1', { id: 'a1', moves: LINE.moves.map(({ uci, san }, index) => ({ uci, san, label: index === 3 ? 'Blunder' : 'Good' })) } as unknown as AiGame);
  const board = { ...aiBoard('b', { id: 'a1', title: 'Opus against Fable' }), line: LINE };
  await pictureOf(go(board, 4));
  expect(painted.words).toContain('??');
  await pictureOf(go(board, 2));
  expect(painted.discs).toEqual([]);
});

test('a great move and a miss have their badges in the picture', async () => {
  const labelled = (label: string) => ({ ...REVIEW, moves: REVIEW.moves.map((move, index) => (index === 3 ? { ...move, label } : move)) }) as unknown as GameReview;
  provide('game:g1', labelled('Great'));
  await pictureOf(game(4));
  expect([painted.discs.includes('deep-great'), painted.words.includes('!'), arrowed('h5', 'e5')]).toEqual([true, true, []]);
  provide('game:g1', labelled('Miss'));
  await pictureOf(game(4));
  expect(painted.discs).toContain('deep-miss');
  const miss = ON_BADGE.miss;
  expect(painted.paths).toContainEqual(['#fff', 'lines' in miss ? miss.lines : null]);
  expect([arrowed('h5', 'e5'), arrowed('b8', 'c6')]).toEqual([['threat'], ['better']]);
});

test('a good move of a puzzle has the thumb that it has on the board', async () => {
  const puzzle = { id: 'p1', fen: START_FEN, orientation: 'white', lead_in: null, solution: [{ uci: 'd2d4', san: 'd4' }] };
  const session = { set: { id: 's1', title: 'Mixed', puzzles: [puzzle] }, index: 0, progress: { results: {} }, puzzle: { puzzle, startFen: START_FEN, played: [], wrongMoves: [], phase: 'choosing', hintSquare: null } };
  const board = setBoard('b', { id: 's1', title: 'Mixed', count: 1 } as never);
  await pictureOf({ ...board, subject: { ...board.subject, session } as never, line: { ...LINE, moves: LINE.moves.slice(0, 1), cursor: 1 } });
  expect(painted.discs).toContain('deep-good-move');
  const thumb = ON_BADGE['good-move'];
  expect(painted.paths).toContainEqual(['#fff', 'lines' in thumb ? thumb.lines : null]);
});

test('a wrong try at a puzzle has the answer to it that the board points at', async () => {
  // White has a queen on h5, and has moved the pawn beside it.
  const { fen } = LINE.moves[3]!;
  const tried = { fen, uci: 'g2g4', san: 'g4', reply: 'f6g4', chances: { before: 60, best: 90, after: 20 } };
  const session = { set: { id: 's1', title: 'Mixed', puzzles: [] }, index: 0, progress: { results: {} }, puzzle: { puzzle: { id: 'p1', fen, orientation: 'white', solution: [] }, startFen: fen, fen, played: [], wrongMoves: [tried], phase: 'solving', other: null, hintSquare: null } };
  const empty = setBoard('b', { id: 's1', title: 'Mixed', count: 1 } as never);
  const board = { ...empty, subject: { ...empty.subject, session } as never, line: { start: fen, moves: [], cursor: 0 } };
  await pictureOf(board);
  expect(arrowed('f6', 'g4')).toEqual([]);
  provide(missKey(tried), { uci: 'g2g4', san: 'g4', comment: '', line: [{ uci: 'g2g4' }, { uci: 'f6h5' }] } as unknown as WrongMoveAnswer);
  await pictureOf(board);
  expect([arrowed('f6', 'g4'), arrowed('f6', 'h5')]).toEqual([[], ['threat']]);
});

test('a badge in the corner of the board is whole', async () => {
  const line = lineFrom(START_FEN, ['e2e4', 'e7e5', 'd1h5', 'g7g6', 'h5e5', 'd8e7', 'e5h8'].map((uci) => ({ uci })), 'me');
  provide('ai-game:a2', { id: 'a2', moves: line.moves.map(({ uci, san }) => ({ uci, san, label: 'Mistake' })) } as unknown as AiGame);
  await pictureOf({ ...aiBoard('b', { id: 'a2', title: 'Opus against Fable' }), line: { ...line, cursor: 7 } });
  // It is 57 wide, on a picture that is 1200 wide.
  const [x, y] = painted.places[0]!;
  expect(x).toBeGreaterThan(1100);
  expect(x + 57).toBeLessThanOrEqual(1200);
  expect(y).toBeGreaterThanOrEqual(0);
});

test('Stockfish’s arrows are there for who has them on the board, and nowhere that they are kept from the player', async () => {
  const board = positionBoard('b', START_FEN, {});
  engine.look([{ fen: shownFen(board), lines: 1, depth: 18 }]);
  await new Promise((done) => setTimeout(done));
  await pictureOf(board);
  expect(arrowed('d2', 'd4')).toEqual([]);
  setAppearance({ arrows: true });
  await pictureOf(board);
  expect(arrowed('d2', 'd4')).toEqual(['better']);
  const puzzle = { ...setBoard('b', 's'), subject: { ...setBoard('b', 's').subject, session: { puzzle: { phase: 'solving', puzzle: {}, wrongMoves: [] }, set: {} } } } as unknown as Board;
  await pictureOf(puzzle);
  expect(arrowed('d2', 'd4')).toEqual([]);
});
