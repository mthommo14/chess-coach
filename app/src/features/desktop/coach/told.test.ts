import type { AiGame, GameReview, Lesson, PuzzleSet, ReviewMove, Walk } from '@/api/types';
import { sessionAt } from '@/features/puzzle/session';

import { lineFrom } from '../store/line';
import { newBoard, START_FEN, type GameSubject, type Subject } from '../store/model';
import { aboutMove, standsOf, toldOf, type Known } from './told';

const NOTHING: Known = { review: null, lesson: null, ai: null };
const LINE = { ...lineFrom(START_FEN, [{ uci: 'e2e4' }, { uci: 'c7c6' }, { uci: 'd2d4' }, { uci: 'd7d5' }], 'me'), cursor: 4 };
const board = (subject: Subject, set = {}) => newBoard('b', subject, { line: LINE, ...set });
const words = (rows: readonly { readonly parts: readonly unknown[] }[]) => rows.map(({ parts }) => parts.join('|'));

test('a move and what the server says about it read as one sentence', () => {
  expect(aboutMove('15...Qg5+', 'Lets them win a knight, starting with 16.f4.')).toBe('15...Qg5+ lets them win a knight, starting with 16.f4.');
  expect(aboutMove('25.Nc6', 'The right answer to your mistake: it attacks the rook on d8.')).toBe('25.Nc6 is the right answer to your mistake: it attacks the rook on d8.');
  expect(aboutMove('9.Ne4', 'A brilliant move: gives up the queen, and it works.')).toBe('9.Ne4 is a brilliant move: gives up the queen, and it works.');
  expect(aboutMove('8.b4', 'Your opponent took on c3, and you did not take back.')).toBe('8.b4: your opponent took on c3, and you did not take back.');
  expect(aboutMove('8.b4', 'Stockfish likes this move as much as any.')).toBe('8.b4: Stockfish likes this move as much as any.');
  expect(aboutMove('35.Re2', 'The game is already lost here.')).toBe('35.Re2: the game is already lost here.');
});

describe('a game', () => {
  const move = (ply: number, san: string, set: Partial<ReviewMove> = {}) =>
    ({ ply, san, label: 'Best', mark: null, by: 'you', stop: false, comment: 'Keeps the game level.', best: san, best_comment: null, puzzles: [], ...set }) as unknown as ReviewMove;
  const review = {
    analysed: true,
    verdict: 'Slipped away over several moves.',
    moments: [{ ply: 2 }, { ply: 3 }],
    moves: [
      move(1, 'e4'),
      move(2, 'c6', { by: 'opponent', label: 'Mistake', comment: 'Gives their advantage away.' }),
      move(3, 'd4', { label: 'Blunder', comment: 'Lets them win a pawn.', best: 'Nf3', best_comment: 'Attacks the pawn on e5.' }),
      move(4, 'd5'),
    ],
  } as unknown as GameReview;
  const subject: GameSubject = { kind: 'game', id: 'g', speed: 'blitz', outcome: 'lost', opponent: 'example_friend', endedAt: null, ready: true, toSee: [3] };

  test('says the verdict, and a moment only once the player has come to it', () => {
    expect(words(toldOf(board(subject), { ...NOTHING, review }))).toEqual(['Slipped away over several moves.', '1...c6 gives their advantage away.']);
    const all = toldOf(board({ ...subject, toSee: [] }), { ...NOTHING, review });
    expect(words(all).at(-1)).toBe('2.d4 lets them win a pawn.\n\n2.Nf3 was better. It attacks the pawn on e5.');
    expect(all.at(-1)!.spot).toEqual({ kind: 'ply', ply: 3, fen: LINE.moves[2]!.fen, flip: false });
  });

  test('says nothing before it is there, and says so when nobody has looked at it', () => {
    expect(toldOf(board(subject), NOTHING)).toEqual([]);
    expect(words(toldOf(board(subject), { ...NOTHING, review: { ...review, analysed: false } }))[0]).toMatch(/^I have not looked at this game yet/);
  });

  test('says how another try at a move did, for as long as it is on the board', () => {
    const judged = { san: 'Nf3', comment: 'Keeps the game level.', played: false };
    const trial = { line: LINE, before: null, retryOf: 3, judged, find: null };
    expect(words([standsOf(board(subject, { trial }), NOTHING)!])).toEqual(['2.Nf3 keeps the game level.']);
    expect(standsOf(board(subject), NOTHING)).toBeNull();
  });
});

describe('puzzles', () => {
  type Results = Record<string, { result: 'solved' | 'failed' | 'skipped'; firstTry: boolean }>;
  const puzzle = (id: string) => ({
    id, kind: 'tactic', fen: START_FEN, orientation: 'white', lead_in: null, fen_before_lead_in: null, solution: [{ uci: 'e2e4', san: 'e4' }], explanation: `Why ${id} works.`,
  });
  const set = { id: 's', rationale: 'Three on the same idea.', puzzles: [puzzle('a'), puzzle('b'), puzzle('c')] } as unknown as PuzzleSet;
  const at = (index: number, results: Results) =>
    board({ kind: 'puzzles', id: 's', title: null, count: 3, done: 0, resume: null, session: sessionAt({ set, progress: { version: 1, results: results as never } }, index, 0) });

  test('each one is explained once it is over, and nothing is said about the one on the board', () => {
    const one = at(2, { a: { result: 'solved', firstTry: true }, b: { result: 'failed', firstTry: false } });
    expect(words(toldOf(one, NOTHING))).toEqual(['Three on the same idea.', '**Yes.** Why a works.', 'Here it is. 1.e4']);
    expect(standsOf(one, NOTHING)).toBeNull();
  });

  test('the score comes at the end', () => {
    const end = (results: Results) => standsOf(at(3, results), NOTHING)!.parts[0];
    const solved = { result: 'solved', firstTry: true } as const;
    const missed = { result: 'failed', firstTry: false } as const;
    expect(end({ a: solved, b: solved, c: solved })).toBe('All 3 the first time.');
    expect(end({ a: solved, b: missed, c: solved })).toBe('2 of 3 the first time. The one that got away comes back another day.');
    expect(end({ a: solved, b: missed, c: missed })).toBe('1 of 3 the first time. The 2 that got away come back another day.');
  });
});

test('a game between AIs says each move with its side, its reason and what was refused', () => {
  const ai = {
    status: 'done', result: '0-1', ended_by: 'checkmate', turning_ply: 3, start_fen: START_FEN, white: { name: 'Opus 5.5' }, black: { name: 'Opus 5.6' },
    moves: [{ san: 'e4', said: 'I take the centre.', seconds: 4, refused: ['Nd5'] }, { san: 'c6', said: '', seconds: null, refused: [] }],
  } as unknown as AiGame;
  const one = board({ kind: 'ai', id: 'x', title: '', status: 'done' });
  const [first, second] = toldOf(one, { ...NOTHING, ai });
  expect(first).toMatchObject({ speaker: { color: 'white', name: 'Opus 5.5', seconds: 4 }, parts: ['1.e4 I take the centre.'], note: 'Tried Nd5 first, which is not allowed.' });
  expect(second).toMatchObject({ speaker: { color: 'black', name: 'Opus 5.6', seconds: null }, parts: ['1...c6'], note: null });
  expect(standsOf(one, { ...NOTHING, ai })!.parts).toEqual(['Opus 5.6 won: checkmate. It turned on 2.d4.']);
});

test('an opening begins with what it is, and where the player leaves it', () => {
  const leave = { fen: LINE.moves[1]!.fen, move: { uci: 'g1f3', san: 'Nf3' }, by: 'you', lesson_moves: [{ uci: 'd2d4', san: 'd4' }], games: 3 };
  const lesson = { intro: 'It fights for the centre. It is solid. It is old.', lines: [{ id: 'l', drills: 0, moves: LINE.moves }], your_record: { games: 5, leaves: [leave] } } as unknown as Lesson;
  const subject: Subject = { kind: 'lesson', id: 'l', name: null, count: 1, done: 0, branch: null, drill: null };
  expect(words(toldOf(board(subject), { ...NOTHING, lesson }))).toEqual(['It fights for the centre. It is solid.\n\nYou played 2.Nf3 in 3 of 5 games. The lesson plays 2.d4 there.']);
});

test('a lesson that waits says at which move', () => {
  const at = (status: Walk['status'], cursor: number) =>
    standsOf(board({ kind: 'walk', id: 'w', title: '', walk: { status } as Walk, from: 0, going: false, trying: null, reply: null }, { line: { ...LINE, cursor } }), NOTHING);
  expect(at('paused', 3)!.parts).toEqual(['We are at move 2. Go on when you like.']);
  expect(at('paused', 4)!.parts).toEqual(['We are at move 2. Go on when you like.']);
  expect(at('paused', 0)!.parts).toEqual(['We are at move 1. Go on when you like.']);
  expect(at('going', 3)).toBeNull();
});
