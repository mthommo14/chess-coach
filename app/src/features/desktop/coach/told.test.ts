import type { AiGame, GameReview, Job, Lesson, LessonLine, Note, PuzzleSet, ReviewMove, Strength, Walk, WrongMoveAnswer } from '@/api/types';
import type { TranscriptItem } from '@/features/chat/chatReducer';
import { createPuzzleState } from '@/features/puzzle/puzzleMachine';
import { sessionAt } from '@/features/puzzle/session';
import type { LocalResult } from '@/features/puzzle/setProgress';

import { startDrill } from '../drill';
import { lineFrom } from '../store/line';
import { freeBoard, newBoard, START_FEN, type GameSubject, type Subject } from '../store/model';
import { gameForTwo, gameFrom, positionBoard, resign } from '../store/play';
import { actOnPuzzle, playOn, sessionOf, withPuzzle } from '../store/subjects';
import { whereOf } from './messages';
import { readMoves } from './moves';
import { aboutMove, kindOf, standsOf, toldBoard, toldOf, type Known } from './told';

const NOTHING: Known = { review: null, lesson: null, ai: null, note: null, miss: null, noMiss: null, strength: null, level: null, job: null, analyses: true, ideas: [], again: null, path: null, coming: false, gone: false, lost: null };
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
  expect(aboutMove('35.b6', 'There was mate in 2. Allows mate in 1. Your win chance would be 0%.')).toBe('35.b6 allows mate in 1. Your win chance would be 0%. There was mate in 2.');
  expect(aboutMove('35.b6', 'There was checkmate.')).toBe('Instead of 35.b6 there was checkmate.');
  expect(aboutMove('29...Re1+', 'There was mate in 2. Lets them win a rook: 30.Kxe1.')).toBe('29...Re1+ lets them win a rook: 30.Kxe1. There was mate in 2.');
  expect(aboutMove('21.Nxc4', 'There was a capture that was better. Your win chance went from 60% to 40%.')).toBe('Instead of 21.Nxc4 there was a capture that was better. Your win chance went from 60% to 40%.');
});

test('says that something is no longer here, and what can be done instead', () => {
  const set = board({ kind: 'puzzles', id: 's', title: 'Forks', count: 8, done: 0, session: null, resume: null, waits: null });
  expect(standsOf(set, NOTHING)).toBeNull();
  expect(words([standsOf(set, { ...NOTHING, gone: true })!])).toEqual(['I no longer have these puzzles. Choose others, or tell me what you want to practise.']);
});

describe('a game', () => {
  const move = (ply: number, san: string, set: Partial<ReviewMove> = {}) =>
    ({ ply, san, fen_before: ply === 1 ? START_FEN : LINE.moves[ply - 2]!.fen, label: 'Best', mark: null, by: 'you', stop: false, comment: 'Keeps the game level.', best: san, best_comment: null, puzzles: [], ...set }) as unknown as ReviewMove;
  const review = {
    analysed: true,
    verdict: 'Slipped away over several moves.',
    line: [],
    start_fen: START_FEN,
    moments: [{ ply: 2 }, { ply: 3 }],
    moves: [
      move(1, 'e4'),
      move(2, 'c6', { by: 'opponent', label: 'Mistake', comment: 'Gives their advantage away.' }),
      move(3, 'd4', { label: 'Blunder', comment: 'Lets them win a pawn.', best: 'Nf3', best_comment: 'Attacks the pawn on e5.' }),
      move(4, 'd5'),
    ],
  } as unknown as GameReview;
  const subject: GameSubject = { kind: 'game', id: 'g', outcome: 'lost', opponent: 'example_friend', endedAt: null, players: null, ready: true, moments: null, toSee: [3] };

  test('says the verdict, and a moment only once the player has come to it', () => {
    expect(words(toldOf(board(subject), { ...NOTHING, review }))).toEqual(['Slipped away over several moves.', '1...c6 gives their advantage away.']);
    const all = toldOf(board({ ...subject, toSee: [] }), { ...NOTHING, review });
    expect(words(all).at(-1)).toBe('2.d4 lets them win a pawn.');
    expect(all.at(-1)!.spot).toEqual({ kind: 'ply', ply: 3, fen: LINE.moves[2]!.fen, flip: false });
  });

  test('keeps the better move of my own slip to itself until I have found it or asked, and tells that of the other side', () => {
    const last = (set: Partial<GameSubject>, moves = review.moves) => words(toldOf(board({ ...subject, toSee: [], ...set }), { ...NOTHING, review: { ...review, moves } })).at(-1);
    expect(last({ told: [3] })).toBe('2.d4 lets them win a pawn.\n\n2.Nf3 was better. It attacks the pawn on e5.');
    expect(last({}, review.moves.map((one) => ({ ...one, by: 'opponent' as const })))).toBe('2.d4 lets them win a pawn.\n\n2.Nf3 was better. It attacks the pawn on e5.');
    // Also when there is nothing more to say of it.
    expect(last({ told: [3] }, review.moves.map((one) => ({ ...one, best_comment: null })))).toBe('2.d4 lets them win a pawn.\n\n2.Nf3 was better.');
  });

  test('says what is great about a move, and quietly under it that its label was a close call', () => {
    const last = (set: Partial<ReviewMove>) => toldOf(board({ ...subject, toSee: [] }), { ...NOTHING, review: { ...review, moves: review.moves.map((one) => (one.ply === 3 ? { ...one, best: one.san, close_call: null, ...set } : one)) } }).at(-1)!;
    const miss = last({ label: 'Miss', comment: 'Lets their mistake go unpunished.', close_call: 'A close call between Miss and Mistake.' });
    expect([words([miss])[0], miss.note]).toEqual(['2.d4 lets their mistake go unpunished.', 'A close call between Miss and Mistake.']);
    expect(last({ label: 'Great', comment: 'The only good move: it attacks the pawn on e5.' })).toMatchObject({ parts: ['2.d4 is the only good move: it attacks the pawn on e5.'], note: null });
    expect(words([last({ label: 'Great', comment: 'Clearly the best move.' })])).toEqual(['2.d4 is clearly the best move.']);
  });

  test('says nothing before it is there, and says so when nobody has looked at it', () => {
    expect(toldOf(board(subject), NOTHING)).toEqual([]);
    expect(words(toldOf(board(subject), { ...NOTHING, review: { ...review, analysed: false } }))[0]).toMatch(/^I have not looked at this game yet/);
  });

  test('says the moments that were looked at while Stockfish is still at work', () => {
    const job = { kind: 'game', status: 'running', step: 'Stockfish is looking at the moves', done: 2, total: 4, ready: null } as Job;
    const growing = { ...review, analysed: false, verdict: null, moves: review.moves.slice(0, 2), moments: review.moments.slice(0, 1) };
    const doing = 'Stockfish is looking at the moves, 2 of 4. You can go through it already.';
    expect(words(toldOf(board({ ...subject, toSee: [2] }), { ...NOTHING, review: growing, job }))).toEqual([doing]);
    expect(words(toldOf(board({ ...subject, toSee: [] }), { ...NOTHING, review: growing, job }))).toEqual([doing, '1...c6 gives their advantage away.']);
  });

  test('says no moment that is in the review and not yet known to the board', () => {
    const verdict = ['Slipped away over several moves.'];
    expect(words(toldOf(board({ ...subject, moments: null, toSee: null }), { ...NOTHING, review }))).toEqual(verdict);
    expect(words(toldOf(board({ ...subject, moments: [2], toSee: [2] }), { ...NOTHING, review }))).toEqual(verdict);
    expect(words(toldOf(board({ ...subject, moments: [2], toSee: [] }), { ...NOTHING, review }))).toEqual([...verdict, '1...c6 gives their advantage away.']);
  });

  test('says how another try at a move did, for as long as it is on the board', () => {
    const said = (judged: object) => {
      const trial = { line: { start: LINE.moves[1]!.fen, moves: [], cursor: 0 }, before: null, retryOf: 3, judged: { san: 'Nf3', comment: 'Keeps the game level.', played: false, mark: null, ...judged } as never, find: null, lead: 0 };
      return standsOf(board(subject, { trial }), NOTHING)!.parts[0];
    };
    expect(said({ label: 'Best' })).toBe('**Yes.** 2.Nf3 keeps the game level.');
    expect(said({ label: 'Good' })).toBe('**Good.** 2.Nf3 keeps the game level.');
    expect(said({ label: 'Mistake', comment: 'Loses a pawn.' })).toBe('2.Nf3 loses a pawn.');
    expect(said({ label: 'Mistake', played: true })).toBe('2.Nf3 keeps the game level. That is what was played in the game.');
    expect(standsOf(board(subject), NOTHING)).toBeNull();
  });
});

describe('puzzles', () => {
  type Results = Record<string, Pick<LocalResult, 'result' | 'firstTry' | 'own' | 'revealed'>>;
  const puzzle = (id: string) => ({
    id, kind: 'tactic', fen: START_FEN, orientation: 'white', lead_in: null, fen_before_lead_in: null, solution: [{ uci: 'e2e4', san: 'e4' }], explanation: `Why ${id} works.`,
  });
  const set = { id: 's', rationale: 'Three on the same idea.', puzzles: [puzzle('a'), puzzle('b'), puzzle('c')] } as unknown as PuzzleSet;
  const at = (index: number, results: Results) =>
    board({ kind: 'puzzles', id: 's', title: null, count: 3, done: 0, resume: null, waits: null, session: sessionAt({ set, progress: { version: 1, results: results as never } }, index, 0) });

  test('each one is explained once it is over, and nothing is said about the one on the board', () => {
    const one = at(2, { a: { result: 'solved', firstTry: true }, b: { result: 'failed', firstTry: false } });
    expect(words(toldOf(one, NOTHING))).toEqual(['Three on the same idea.', '**Yes.** Why a works.', 'Here it is. 1.e4']);
    expect(standsOf(one, NOTHING)).toBeNull();
  });

  test('the moves told of one that is over can still be pressed when the next is on the board, also the mistake it came from', () => {
    const [one, reply] = LINE.moves;
    const mine = { ...puzzle('a'), fen: one!.fen, lead_in: { uci: one!.uci, san: one!.san }, fen_before_lead_in: START_FEN, solution: [{ uci: reply!.uci, san: reply!.san }], explanation: 'Your 1.e4 was a slip. Black goes on with 1...c6. Better was 1.d4.' };
    const own = { ...set, puzzles: [mine, puzzle('b')] } as unknown as PuzzleSet;
    const next = board({ kind: 'puzzles', id: 's', title: null, count: 2, done: 1, resume: null, waits: null, session: sessionAt({ set: own, progress: { version: 1, results: { a: { result: 'solved', firstTry: true } } as never } }, 1, 0) });
    const told = toldOf(next, NOTHING)[1]!;
    const { pieces } = readMoves(told.parts.map(String), [told.line!], whereOf(told.spot, null));
    expect(pieces.flat().flatMap((piece) => (piece.kind === 'move' ? [piece.number + piece.san] : []))).toEqual(['1.e4', '1...c6', '1.d4']);
  });

  test('a skipped one has a word of its own, which tells no move', () => {
    expect(words(toldOf(at(1, { a: { result: 'skipped', firstTry: false } }), NOTHING))).toEqual(['Three on the same idea.', 'Skipped.']);
  });

  test('why a try is not the move is said for as long as the puzzle waits for another', () => {
    const miss = { uci: 'd2d4', san: 'd4', comment: 'Lets them win a pawn.', line: [] } as unknown as WrongMoveAnswer;
    const solving = actOnPuzzle(at(0, {}), { type: 'lead_in_played', now: 0 });
    expect(standsOf(solving, { ...NOTHING, miss })).toBeNull();
    const tried = actOnPuzzle(solving, { type: 'move', uci: 'd2d4', now: 1 });
    expect(standsOf(tried, { ...NOTHING, miss })).toMatchObject({ parts: ['1.d4 lets them win a pawn.'], tried: { puzzle: 'a', count: 1 } });
    expect(standsOf(tried, NOTHING)).toBeNull();
    expect(standsOf(tried, { ...NOTHING, miss: { ...miss, uci: 'a2a3' } })).toBeNull();
  });

  test('why nobody can say it now stands in the place of the reason, and only under a try', () => {
    const noMiss = 'Stockfish has thought as long as it can today for you. It is back tomorrow at 8:00 am.';
    const solving = actOnPuzzle(at(0, {}), { type: 'lead_in_played', now: 0 });
    expect(standsOf(solving, { ...NOTHING, noMiss })).toBeNull();
    expect(standsOf(actOnPuzzle(solving, { type: 'move', uci: 'd2d4', now: 1 }), { ...NOTHING, noMiss })!.parts).toEqual([noMiss]);
    expect(standsOf(other(24), { ...NOTHING, noMiss })!.parts).toEqual([`That takes you from 80% to 24%. ${noMiss}`]);
  });

  /** 1.d4 in place of 1.e4, and what Stockfish in the browser says of it. */
  const other = (after: number, before = 52) => {
    const looked = actOnPuzzle(actOnPuzzle(at(0, {}), { type: 'lead_in_played', now: 0 }), { type: 'move', uci: 'd2d4', now: 1, weigh: true });
    return actOnPuzzle(looked, { type: 'weighed', chances: { before, best: 80, after }, now: 2 });
  };

  test('a bad move says first what it did to the chance, and why as soon as the server has said it', () => {
    // The server says what it comes to as well, from a search of its own, and one number is enough.
    const miss = { uci: 'd2d4', san: 'd4', comment: 'Lets them win a pawn. Your win chance would be 22%.', why: 'Lets them win a pawn.', line: [] } as unknown as WrongMoveAnswer;
    const bad = other(24);
    expect(standsOf(bad, NOTHING)).toMatchObject({ parts: ['That takes you from 80% to 24%.'], tried: { puzzle: 'a', count: 1 } });
    expect(standsOf(bad, { ...NOTHING, miss })!.parts).toEqual(['That takes you from 80% to 24%. 1.d4 lets them win a pawn.']);
    // Where there is no reason to give, how bad it is has been said with the chances.
    const bare = { ...miss, comment: 'Turns a won game into a bad one. Your win chance would be 22%.', why: null };
    expect(standsOf(bad, { ...NOTHING, miss: bare })!.parts).toEqual(['That takes you from 80% to 24%.']);
    const left = { ...miss, comment: 'There was a piece to win. Your win chance would be 22%.', why: 'There was a piece to win.' };
    expect(standsOf(bad, { ...NOTHING, miss: left })!.parts).toEqual(['That takes you from 80% to 24%. Instead of 1.d4 there was a piece to win.']);
    // And it is still there when the piece has gone back.
    expect(standsOf(actOnPuzzle(bad, { type: 'taken_back' }), { ...NOTHING, miss })!.parts).toEqual(['That takes you from 80% to 24%. 1.d4 lets them win a pawn.']);
  });

  test('a good move says what it did for as long as it is asked how to go on, and does not tell the better one', () => {
    const good = other(71);
    expect(standsOf(good, NOTHING)).toMatchObject({ parts: ['Good move: you keep 71%. The best one keeps 80%.'] });
    // What is asked about the position it led to stands after it.
    expect(standsOf(good, NOTHING)!.ended).toBe(sessionOf(good)!.puzzle!.fen);
    expect(standsOf(actOnPuzzle(good, { type: 'better' }), NOTHING)).toBeNull();
    const kept = actOnPuzzle(good, { type: 'keep', now: 3 });
    expect(standsOf(kept, NOTHING)).toBeNull();
    expect(words(toldOf(kept, NOTHING)).at(-1)).toBe('Good move: you kept 71%. The best one would have kept 80%.');
  });

  test('somebody who is new to chess gets no number for a try, as from the server', () => {
    const fresh: Known = { ...NOTHING, level: 'new' };
    const miss = { uci: 'd2d4', san: 'd4', comment: 'Lets them win a pawn.', why: 'Lets them win a pawn.', line: [] } as unknown as WrongMoveAnswer;
    expect(standsOf(other(71), fresh)!.parts).toEqual(['Good move. There is a better one.']);
    expect(words(toldOf(actOnPuzzle(other(71), { type: 'keep', now: 3 }), fresh)).at(-1)).toBe('Good move. There was a better one.');
    expect(standsOf(other(24), { ...fresh, miss })!.parts).toEqual(['That makes your position worse. 1.d4 lets them win a pawn.']);
  });

  test('a puzzle that is tried once more says how it stands on the board, and what is kept of it stays', () => {
    const own = { ply: 0, uci: 'd2d4', chances: { before: 52, best: 80, after: 71 } };
    const kept = { a: { result: 'good', firstTry: false, mistakes: 0, hints: 0, own } } as unknown as Results;
    const said = (one: ReturnType<typeof at>) => words(toldOf(one, NOTHING))[1];
    expect(said(at(0, kept))).toBe('Good move: you kept 71%. The best one would have kept 80%.');
    const again = withPuzzle(at(0, kept), { ...sessionOf(at(0, kept))!, puzzle: createPuzzleState(set.puzzles[0]!, 5) });
    expect(said(again)).toBe('Good move: you kept 71%. The best one would have kept 80%.');
    const solved = actOnPuzzle(again, { type: 'move', uci: 'e2e4', now: 6 });
    expect(said(solved)).toBe('**Yes.** Why a works.');
    // It counts as it went the first time, and that is what is said of it once another puzzle is on the board.
    expect(sessionOf(solved)!.progress.results.a).toMatchObject({ result: 'good', own });
    expect(sessionOf(solved)!.pendingAttempt).toBeNull();
    // The other way round: solved the first time, and a good move now.
    const first = { a: { result: 'solved', firstTry: true, mistakes: 0, hints: 0 } } as unknown as Results;
    const looked = actOnPuzzle(withPuzzle(at(0, first), { ...sessionOf(at(0, first))!, puzzle: createPuzzleState(set.puzzles[0]!, 5) }), { type: 'move', uci: 'd2d4', now: 6, weigh: true });
    const good = actOnPuzzle(actOnPuzzle(looked, { type: 'weighed', chances: own.chances, now: 7 }), { type: 'keep', now: 8 });
    expect(said(good)).toBe('Good move: you kept 71%. The best one would have kept 80%.');
  });

  test('a move as good as the answer is right, and the answer is told with it', () => {
    expect(words(toldOf(other(78), NOTHING)).at(-1)).toBe('**Yes.** That is as good as the answer, 1.e4. Why a works.');
  });

  test('one that was given up after a good move says so, and tells the answer only to who asked for it', () => {
    const one = at(2, { a: { result: 'good', firstTry: false, revealed: true }, b: { result: 'good', firstTry: false } });
    expect(words(toldOf(one, NOTHING)).slice(1)).toEqual(['You had found a good move. The better one is 1.e4', 'You found a good move. There was a better one.']);
  });

  test('of a puzzle with several safe moves the first is shown', () => {
    const safe = { ...puzzle('a'), kind: 'safe_move', solution: [], acceptable: [{ uci: 'g1f3', san: 'Nf3' }, { uci: 'd2d4', san: 'd4' }] };
    const own = { ...set, puzzles: [safe, puzzle('b')] } as unknown as PuzzleSet;
    const next = board({ kind: 'puzzles', id: 's', title: null, count: 2, done: 1, resume: null, waits: null, session: sessionAt({ set: own, progress: { version: 1, results: { a: { result: 'failed', firstTry: false } } as never } }, 1, 0) });
    expect(toldOf(next, NOTHING)[1]).toMatchObject({ parts: ['Here it is. 1.Nf3'], line: { moves: [{ san: 'Nf3' }] } });
  });

  test('what the coach has said of the set in its own words is not said once more', () => {
    const answer = (...texts: string[]): TranscriptItem => ({ kind: 'assistant', id: 'x', createdAt: '', status: 'done', parts: [{ kind: 'puzzle_set', id: 'p', set } as never, ...texts.map((text, index) => ({ kind: 'text', id: `${index}`, text }) as const)] });
    expect(words(toldOf(at(0, {}), NOTHING, [answer('Three puzzles are on the board.')]))).toEqual([]);
    expect(words(toldOf(at(0, {}), NOTHING, [answer()]))).toEqual(['Three on the same idea.']);
    // What led to the set still stands before the first of its puzzles.
    expect(toldOf(at(1, { a: { result: 'solved', firstTry: true } }), NOTHING, [answer('Three puzzles are on the board.')])).toMatchObject([{ id: 'puzzle 0', begins: 's' }]);
  });

  test('a game that goes on from a puzzle keeps what was said of the set over it', () => {
    const game = playOn(actOnPuzzle(other(71), { type: 'keep', now: 3 }), 'g');
    expect(toldOf(game, { ...NOTHING, strength: { level: 4, confidence: 0.8, games: 20 } as unknown as Strength }).map(({ id }) => id)).toEqual(['why', 'puzzle 0', 'plays on']);
    expect(words(toldOf(game, NOTHING)).at(-1)).toBe('You play on from here.');
    expect(kindOf(game)).toBe('Puzzles');
    expect(standsOf(resign(game), NOTHING)!.parts[0]).toMatch(/^You gave up/);
  });

  test('the score comes at the end', () => {
    const end = (results: Results) => standsOf(at(3, results), NOTHING)!.parts[0];
    const solved = { result: 'solved', firstTry: true } as const;
    const missed = { result: 'failed', firstTry: false } as const;
    expect(end({ a: solved, b: solved, c: solved })).toBe('All three the first time.');
    expect(end({ a: solved, b: missed, c: solved })).toBe('2 of 3 the first time. The one that got away comes back another day.');
    expect(end({ a: solved, b: missed, c: missed })).toBe('1 of 3 the first time. The two that got away come back another day.');
  });
});

test('a game between AIs says each move with its side, its reason and what was refused', () => {
  const ai = {
    status: 'done', result: '0-1', ended_by: 'checkmate', turning_ply: 3, start_fen: START_FEN, white: { id: 'claude-a', name: 'Opus 5.5' }, black: { id: 'claude-b', name: 'Opus 5.6' },
    moves: [{ san: 'e4', said: 'I take the centre.', seconds: 4, refused: ['Nd5'] }, { san: 'c6', said: '', seconds: null, refused: [] }],
  } as unknown as AiGame;
  const one = board({ kind: 'ai', id: 'x', title: '', status: 'done', mine: null });
  const [first, second] = toldOf(one, { ...NOTHING, ai });
  expect(first).toMatchObject({ speaker: { color: 'white', name: 'Opus 5.5', seconds: 4 }, parts: ['1.e4 I take the centre.'], note: 'Tried Nd5 first, which is not allowed.' });
  expect(second).toMatchObject({ speaker: { color: 'black', name: 'Opus 5.6', seconds: null }, parts: ['1...c6'], note: null });
  expect(standsOf(one, { ...NOTHING, ai })!.parts).toEqual(['Checkmate. Opus 5.6 beat Opus 5.5. It turned on 2.d4. One game does not show who is stronger.']);
});

test('two Stockfishes say nothing, so only the moves that cost something have a row', () => {
  const ai = {
    status: 'done', result: '*', ended_by: 'stopped', turning_ply: null, start_fen: START_FEN, white: { id: 'stockfish-1', name: 'Stockfish, step 1' }, black: { id: 'stockfish-2', name: 'Stockfish, step 2' },
    moves: [{ san: 'e4', said: '', seconds: 0.4, refused: [], label: 'Best', comment: 'Fine.' }, { san: 'c6', said: '', seconds: 0.3, refused: [], label: 'Blunder', comment: 'Loses a pawn.', best: 'e5' }],
  } as unknown as AiGame;
  const rows = toldOf(board({ kind: 'ai', id: 'x', title: '', status: 'done', mine: null }), { ...NOTHING, ai });
  expect(words(rows)).toEqual([expect.stringMatching(/^Stockfish does not say why/), '1...c6']);
  expect(rows[1]).toMatchObject({ speaker: { name: 'Stockfish, step 2', seconds: null }, note: 'Stockfish: Loses a pawn. 1...e5 was better.' });
});

test('an opening begins with what it is, and where the player leaves it', () => {
  const leave = { fen: LINE.moves[1]!.fen, move: { uci: 'g1f3', san: 'Nf3' }, by: 'you', lesson_moves: [{ uci: 'd2d4', san: 'd4' }], games: 3 };
  const lesson = { intro: 'It fights for the centre. It is solid. It is old.', lines: [{ id: 'l', drills: 0, moves: LINE.moves }], your_record: { games: 5, leaves: [leave] } } as unknown as Lesson;
  const subject: Subject = { kind: 'lesson', id: 'l', name: null, count: 1, done: 0, branch: null, drill: null };
  expect(words(toldOf(board(subject), { ...NOTHING, lesson }))).toEqual(['It fights for the centre. It is solid.\n\nYou played 2.Nf3 in 3 of 5 games. The lesson plays 2.d4 there.']);
  const line = { id: 'l', name: 'Main line', drills: 0, moves: LINE.moves } as unknown as LessonLine;
  const drilled = (at: number, mistakes: number) => words(toldOf(board({ ...subject, drill: { ...startDrill(line), at, mistakes } } as Subject), { ...NOTHING, lesson: { ...lesson, side: 'white' } })).slice(1);
  expect(drilled(0, 0)).toEqual(['Now from memory: the main line. You have White, and I answer.']);
  expect(drilled(line.moves.length, 0)[1]).toBe('That was the whole line, without a slip. It comes back later, to see whether it stayed.');
  expect(drilled(line.moves.length, 2)[1]).toBe('That was the whole line, with 2 slips. It comes back tomorrow.');
});

describe('a board of the player\'s own', () => {
  const strength: Strength = { level: 4, confidence: 'good', games: 44, games_needed: 10 };
  const said = (one: Parameters<typeof toldOf>[0], known = NOTHING, items: readonly TranscriptItem[] = []) => words(toldOf(one, known, items));

  test('begins with who has the other side, and how strong it is once that is known', () => {
    expect(said(gameFrom('b', {}))).toEqual(['Ask me whenever you like.']);
    expect(said(gameFrom('b', {}), { ...NOTHING, strength })).toEqual(['Stockfish plays at step 4 of 10 and makes about as many mistakes as you did in your last 44 games. Ask me whenever you like.']);
    // Without enough games to go by, the step comes from the level of the player.
    expect(said(gameFrom('b', {}), { ...NOTHING, strength: { ...strength, level: 1, confidence: null, games: 0 } })).toEqual(['You play against Stockfish, a chess program, at the easiest of its 10 steps. Ask me whenever you like.']);
    expect(said(gameFrom('b', {}), { ...NOTHING, strength: { ...strength, level: 2, confidence: null, games: 0 } })).toEqual(['Stockfish plays at step 2 of 10, which suits your level. Ask me whenever you like.']);
    expect(said(gameFrom('b', { level: 1, goal: 'queen' }))[0]).toContain('Whoever does it first has won.');
    expect(said(gameFrom('b', { level: 3, goal: 'win' }), { ...NOTHING, strength })).toEqual(['You can win this. Stockfish plays at step 3 of 10. Ask me whenever you like.']);
  });

  test('says what to do with something that was pasted, and nothing when the coach has just set it up', () => {
    expect(said(positionBoard('b', LINE.moves[1]!.fen))[0]).toMatch(/^Here it is/);
    expect(said(positionBoard('b', START_FEN, { line: LINE, name: 'A pasted game' }))[0]).toMatch(/^The moves are on the board/);
    // The moves of the player's own question need no words but the question.
    expect(said(positionBoard('b', START_FEN, { line: LINE }))).toEqual([]);
    const setUp = { kind: 'assistant', id: 'a', createdAt: '', status: 'done', parts: [{ kind: 'tool', id: 'p', toolId: 't', name: 'start_practice_game', label: '', status: 'ok', summary: null }] } as const;
    expect(said(gameFrom('b', { level: 3 }), NOTHING, [setUp])).toEqual([]);
  });

  test('asks where to start only while nothing has been said', () => {
    expect(said(freeBoard('b'))[0]).toMatch(/^Where shall we start\?/);
    const asked = { kind: 'assistant', id: 'a', createdAt: '', status: 'done', parts: [{ kind: 'text', id: 't', text: 'Shall we find out what suits you?' }] } as const;
    expect(said(freeBoard('b'), NOTHING, [asked])).toEqual([]);
    expect(said({ ...freeBoard('b'), line: LINE }, { ...NOTHING, strength }, [asked])).toHaveLength(1);
  });

  test('says how it came out', () => {
    expect(standsOf(gameFrom('b', {}), NOTHING)).toBeNull();
    const played = { ...gameFrom('b', {}), line: LINE };
    expect(standsOf(resign(played), NOTHING)!.parts).toEqual(['You gave up at move 3.']);
    // A piece that was just lost is spoken of while the game goes on, and how it ended comes before that.
    const lost = { piece: 'q', square: 'f7', got: null, before: '', now: '' } as const;
    expect(standsOf(played, { ...NOTHING, lost })!.parts).toEqual(['Your queen on f7 was taken.']);
    expect(standsOf(resign(played), { ...NOTHING, lost })!.parts).toEqual(['You gave up at move 3.']);
    // Every other end is in ended.test.ts.
    expect(said(gameForTwo('b', { turns: false }))).toEqual(['White and Black take turns on this board. I say nothing unless you ask me.']);
  });
});

test('a note says what it is about', () => {
  const note = { about: 'A piece that cannot move without giving up a better one.' } as unknown as Note;
  const subject: Subject = { kind: 'note', id: 'tactics/pin', title: 'Pin', at: 0, answer: null, question: null, tries: 0, verdict: null, text: '', after: [] };
  expect(words(toldOf(board(subject), { ...NOTHING, note }))).toEqual(['A piece that cannot move without giving up a better one.']);
  expect(toldOf(board(subject), NOTHING)).toEqual([]);
});

test('the talk stays with the game while a second board is looked at', () => {
  const game = newBoard('g', { kind: 'game', id: 'g', outcome: 'won', opponent: null, endedAt: null, players: null, ready: true, moments: null, toSee: [] });
  const beside = freeBoard('p');
  expect(toldBoard({ boards: [game, beside], active: 'p' })).toBe(game);
  expect(toldBoard({ boards: [game, beside], active: 'g' })).toBe(game);
  expect(toldBoard({ boards: [beside], active: 'p' })).toBe(beside);
  expect([kindOf(game), kindOf(beside), kindOf(gameFrom('b', {}))]).toEqual(['Game', null, 'Game']);
});

test('a game that is played beside one that was gone through has its own words, also when it is over', () => {
  const reviewed = newBoard('g', { kind: 'game', id: 'g', outcome: 'won', opponent: 'Stockfish', endedAt: null, players: null, ready: true, moments: null, toSee: [] });
  for (const played of [gameFrom('p', {}), resign(gameFrom('p', {})), gameForTwo('p', { turns: false })]) expect(toldBoard({ boards: [played, reviewed], active: 'p' })).toBe(played);
});

test('a lesson that waits says at which move', () => {
  const at = (status: Walk['status'], cursor: number) =>
    standsOf(board({ kind: 'walk', id: 'w', title: '', walk: { status } as Walk, from: 0, going: false, trying: null, reply: null }, { line: { ...LINE, cursor } }), NOTHING);
  expect(at('paused', 3)!.parts).toEqual(['We are at move 2. Go on when you like.']);
  expect(at('paused', 4)!.parts).toEqual(['We are at move 2. Go on when you like.']);
  expect(at('paused', 0)!.parts).toEqual(['We are at move 1. Go on when you like.']);
  expect(at('going', 3)).toBeNull();
});


test('a game that is not analysed says so, and what goes on while it is', () => {
  const subject: Subject = { kind: 'game', id: 'g', outcome: 'lost', opponent: 'example_friend', endedAt: null, players: null, ready: true, moments: null, toSee: null };
  const review = { analysed: false, moments: [], moves: [], line: [], start_fen: START_FEN } as unknown as GameReview;
  const job = { kind: 'game', status: 'running', step: 'Stockfish is looking at the moves', done: 34, total: 80, error: null } as Job;
  const said = (known: Partial<Known>) => words(toldOf(board(subject), { ...NOTHING, ...known }));
  expect(said({ review })).toEqual(['I have not looked at this game yet. Go through it on the board, and ask me about any move.']);
  // One that was pasted is on the board before the server has it.
  expect(said({ job })).toEqual(['Stockfish is looking at the moves, 34 of 80. You can go through it already.']);
  expect(said({ review, job: { ...job, status: 'failed', error: 'Stockfish stopped.' } })).toEqual(['Stockfish stopped.']);
  expect(said({})).toEqual([]);
});
