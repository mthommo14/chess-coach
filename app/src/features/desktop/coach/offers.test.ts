import type { GameReview, Job, Lesson, LessonLine, Path, PathDo, PuzzleSet, ReviewMove, TrainingOptions, WrongMoveAnswer } from '@/api/types';
import { INITIAL_CHAT_STATE, type TranscriptItem } from '@/features/chat/chatReducer';
import { sessionAt } from '@/features/puzzle/session';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import { startDrill } from '../drill';
import { tryMove } from '../store/layers';
import { lineFrom } from '../store/line';
import { freeBoard, newBoard, PLAY, START_FEN, type Board, type GameSubject, type PuzzlesSubject, type Subject, type WalkSubject } from '../store/model';
import { gameFrom, positionBoard, resign } from '../store/play';
import { actOnPuzzle, answerWhole, playOn } from '../store/subjects';
import { afterSet, offersOf, questionsAbout, startOffers, withWhy } from './offers';
import type { Known } from './told';

const LINE = { ...lineFrom(START_FEN, [{ uci: 'e2e4' }, { uci: 'c7c6' }, { uci: 'd2d4' }, { uci: 'd7d5' }], 'me'), cursor: 0 };
const move = (ply: number, set: Partial<ReviewMove> = {}) => ({ ply, san: 'e4', fen_before: LINE.moves[ply - 2]?.fen ?? START_FEN, label: 'Best', mark: null, by: 'you', stop: false, puzzles: [], ...set }) as unknown as ReviewMove;
const review = {
  analysed: true,
  moments: [{ ply: 2 }, { ply: 3 }],
  moves: [move(1), move(2, { by: 'opponent', label: 'Mistake' }), move(3, { label: 'Blunder', puzzles: ['p'] }), move(4)],
} as unknown as GameReview;
const KNOWN: Known = { review, lesson: null, ai: null, note: null, miss: null, noMiss: null, strength: null, level: null, job: null, analyses: true, ideas: [], again: null, path: null, coming: false, gone: false, lost: null, costs: null };
const subject: GameSubject = { kind: 'game', id: 'g', outcome: 'lost', opponent: null, endedAt: null, players: null, ready: true, moments: null, toSee: [2, 3] };
const at = (cursor: number, set: Partial<Board> = {}) => newBoard('b', subject, { line: { ...LINE, cursor }, ...set });
const inThread = (board: Board, items: readonly TranscriptItem[] = [], ...others: readonly Board[]) => ({ boards: [board, ...others], active: board.id, chat: { ...INITIAL_CHAT_STATE, items } });
const labels = (board: Board, items: readonly TranscriptItem[] = [], known = KNOWN, ...others: readonly Board[]) => {
  const offers = offersOf(board, known, inThread(board, items, ...others));
  return offers && [offers.prompt, ...offers.options.map(({ label }) => label)];
};

test('a game is gone through from moment to moment', () => {
  expect(labels(at(0))).toEqual([null, 'Show me the first moment']);
  expect(labels(at(2))).toEqual(['Moment 1 of 2', 'Why is it bad?', 'Next moment']);
  expect(labels(at(3, { subject: { ...subject, toSee: [] } }))).toEqual(['Moment 2 of 2', 'Why is it bad?', 'Puzzles from this game', 'Look at another game']);
  // Opened at the last one, the others are still to be seen.
  expect(labels(at(3))).toEqual(['Moment 2 of 2', 'Why is it bad?', 'Show me moment 1']);
  expect(labels(at(1, { subject: { ...subject, toSee: [3] } }))).toEqual([null, 'Next moment']);
  expect(labels(at(4, { subject: { ...subject, toSee: [] } }))).toBeNull();
  expect(labels(at(4, { subject: { ...subject, toSee: [2] } }))).toEqual([null, 'Show me moment 1']);
  expect(offersOf(at(0), KNOWN, inThread(at(0)))!.options[0]!.act).toEqual({ kind: 'go', ply: 2 });
});

test('a game is not played on from a position where it is over', () => {
  const over = { ...subject, toSee: [] };
  const end = lineFrom('8/7k/5K2/8/2Q5/8/8/8 b - - 0 4', [{ uci: 'h7h6' }, { uci: 'c4f7' }], 'me');
  const known = { ...KNOWN, review: { ...review, moments: [{ ply: 2 }], moves: [move(1), move(2, { san: 'Qf7', label: 'Blunder', fen_before: end.moves[0]!.fen })] } as unknown as GameReview };
  expect(labels(at(2, { subject: over, line: { ...end, cursor: 2 } }), [], known)).toEqual([null, 'Why is it bad?', 'Look at another game']);
  // The best move in place of the one that was played can end it as well.
  const tried = (uci: string) => {
    const line = { ...lineFrom('7k/5K2/8/6Q1/8/8/8/8 w - - 0 5', [{ uci }], 'me'), cursor: 1 };
    return labels(at(2, { subject: over, trial: { line, before: null, retryOf: 3, judged: { label: 'Best', mark: null, played: false, reply_line: [] } as never, find: null, lead: 0 } }));
  };
  expect(tried('g5a5')).toContain('Play it on from here');
  expect(tried('g5h5')).toEqual([null, 'Puzzles from this game', 'Look at another game']);
});

test('while Stockfish is still looking, the moments that are there can be gone to, and none is the last', () => {
  const growing = { ...KNOWN, review: { ...review, analysed: false } as GameReview, job: { kind: 'game', status: 'running' } as Job };
  expect(labels(at(0), [], growing)).toEqual([null, 'Show me the first moment']);
  expect(labels(at(2), [], growing)).toEqual(['Moment 1', 'Why is it bad?', 'Next moment']);
  expect(labels(at(3, { subject: { ...subject, toSee: [] } }), [], growing)).toEqual(['Moment 2', 'Why is it bad?']);
});

test('the better move of my own slip is told when I ask for it', () => {
  const known = { ...KNOWN, review: { ...review, moves: review.moves.map((one) => ({ ...one, best: 'Nf3' })) } as GameReview };
  expect(labels(at(3), [], known)).toEqual(['Moment 2 of 2', 'What was better?', 'Why is it bad?', 'Show me moment 1']);
  expect(labels(at(3, { subject: { ...subject, told: [3] } }), [], known)).not.toContain('What was better?');
  expect(labels(at(2), [], known)).not.toContain('What was better?');
});

describe('a puzzle that is over', () => {
  const puzzle = { id: 'a', kind: 'tactic', fen: START_FEN, orientation: 'white', lead_in: null, fen_before_lead_in: null, solution: [{ uci: 'e2e4', san: 'e4' }], acceptable: [], themes: [], explanation: '' };
  const fresh = newBoard('p', { kind: 'puzzles', id: 's', title: null, count: 2, done: 0, resume: null, waits: null, session: sessionAt({ set: { id: 's', puzzles: [puzzle, { ...puzzle, id: 'b' }] } as unknown as PuzzleSet, progress: EMPTY_PROGRESS }, 0, 0) });
  const tried = (after: number) => actOnPuzzle(actOnPuzzle(fresh, { type: 'move', uci: 'd2d4', now: 1, weigh: true }), { type: 'weighed', chances: { before: 52, best: 80, after }, now: 2 });
  const miss = { uci: 'd2d4', san: 'd4', comment: '', line: [{ uci: 'd2d4' }, { uci: 'd7d5' }] } as unknown as WrongMoveAnswer;

  test('can be played on from where it was solved', () => {
    const solved = actOnPuzzle(fresh, { type: 'move', uci: 'e2e4', now: 1 });
    expect(labels(solved)).toEqual([null, 'Why does it work?', 'Play on from here', 'Three more like it']);
    expect(offersOf(solved, KNOWN, inThread(solved))!.options[1]!.act).toEqual({ kind: 'playOn' });
    // Not from a move before its end, and not after the answer was shown.
    expect(labels({ ...solved, line: { ...solved.line, cursor: 0 } })).toEqual([null, 'Why does it work?', 'Three more like it']);
    const shown = answerWhole(actOnPuzzle(fresh, { type: 'reveal', now: 1 }), 2);
    expect(labels(shown)).toEqual([null, 'Why does it work?', 'Three more like it']);
  });

  test('after a good move there is the better one to see', () => {
    const good = tried(60);
    // The two ways on are under the board.
    expect(labels(good)).toBeNull();
    expect(labels(actOnPuzzle(good, { type: 'better' }))).toBeNull();
    const kept = actOnPuzzle(good, { type: 'keep', now: 3 });
    expect(labels(kept)).toEqual([null, 'Show me the better one', 'Play on from here']);
    expect(labels(playOn(kept, 'g'))).toBeNull();
  });

  test('a bad move can be asked why', () => {
    expect(labels(tried(20), [], { ...KNOWN, miss })).toEqual([null, 'Show me why']);
    expect(labels(tried(20))).toBeNull();
  });

  test('why comes first beside what the coach has offered as well, and three are the most', () => {
    const option = (label: string) => ({ label, message: `${label}.`, detail: null, start: null });
    const clue = { prompt: null, options: [option('Give me another clue'), option('Show me the answer')] };
    const beside = (board: Board, known = miss, asked = clue) => withWhy(asked, board, known).options.map(({ label }) => label);
    expect(beside(tried(20))).toEqual(['Show me why', 'Give me another clue', 'Show me the answer']);
    expect(withWhy(clue, tried(20), miss).options[0]!.act).toEqual({ kind: 'happens' });
    expect(beside(tried(20), miss, { ...clue, options: [...clue.options, option('Let me keep looking')] })).toHaveLength(3);
    // With nothing to show for the try, or no try at all, the coach's own stay as they are.
    expect(withWhy(clue, tried(20), { ...miss, line: miss.line.slice(0, 1) })).toBe(clue);
    expect(withWhy(clue, tried(20), null)).toBe(clue);
    expect(withWhy(clue, fresh, miss)).toBe(clue);
    const back = actOnPuzzle(tried(20), { type: 'taken_back' });
    expect(beside(back)[0]).toBe('Show me why');
    expect(withWhy(clue, tryMove(back, 'g1f3'), miss)).toBe(clue);
  });
});

test('after the last puzzle of a set there are more of them, and a set that waits already is the first thing to press', () => {
  const set = (id: string, puzzle: object | null, results: object = {}) => newBoard(id, { kind: 'puzzles', id, title: null, count: 3, done: 0, resume: null, waits: null, session: { set: { id, puzzles: [], endless: false }, index: 3, puzzle, progress: { version: 1, results } } } as unknown as Subject);
  const over = set('one', null, { a: { result: 'solved' } });
  expect(labels(over)).toEqual([null, 'Three more like these', 'Put a set together']);
  const waiting = set('two', { phase: 'solving' });
  const offers = offersOf(over, KNOWN, inThread(over, [], waiting))!;
  expect(offers.options.map(({ label }) => label)).toEqual(['Start them', 'Put a set together']);
  expect(offers.options[0]!.act).toEqual({ kind: 'board', id: 'two' });
  // A game that was left for them is the first thing to go back to, and one that is over is not there.
  const left = gameFrom('mine', { level: 3 });
  const game = { ...left, line: LINE };
  expect(labels(over, [], KNOWN, game)).toEqual([null, 'Back to your game', 'Three more like these', 'Put a set together']);
  for (const other of [left, resign(game)]) expect(labels(over, [], KNOWN, other)).not.toContain('Back to your game');
  // Once it was begun, it is a board like any other.
  expect(labels(over, [], KNOWN, set('two', { phase: 'solving' }, { b: { result: 'failed' } }))).toContain('Three more like these');
});

test('a pasted game has one thing to do with it, where there is a computer that can look at it', () => {
  const pasted = positionBoard('b', START_FEN, { subject: { ...PLAY, label: 'Alex against Sam', pasted: '1. e4 c6' }, line: LINE });
  expect(offersOf(pasted, KNOWN, inThread(pasted))).toMatchObject({ prompt: null, options: [{ label: 'Keep it and look at it', act: { kind: 'keep' } }] });
  expect(labels(pasted, [{ kind: 'user', id: 'u', text: 'Who is better?', createdAt: '', board: null } as unknown as TranscriptItem])).toEqual([null, 'Keep it and look at it']);
  expect(labels(pasted, [], { ...KNOWN, analyses: false })).toBeNull();
});

test('the coach is asked about the move by its name', () => {
  const why = (cursor: number, known = KNOWN) => offersOf(at(cursor), known, inThread(at(cursor)))!.options.find(({ label }) => label.startsWith('Why'))!;
  expect(why(2)).toMatchObject({ label: 'Why is it bad?', message: 'Why is 1...e4 bad?' });
  const good = { ...KNOWN, review: { ...review, moves: review.moves.map((one) => ({ ...one, label: 'Best' })) } as GameReview };
  expect(why(3, good)).toMatchObject({ label: 'Why is it good?', message: 'Why is 2.e4 good?' });
});

test('in a game from a set-up position the move has the number and the side it had there', () => {
  const ending = lineFrom('6k1/6pp/8/8/8/8/5PPP/3R2K1 b - - 0 34', [{ uci: 'g8f7' }, { uci: 'd1d7' }], 'me');
  const moves = [move(1, { san: 'Kf7', label: 'Blunder', fen_before: ending.start }), move(2, { san: 'Rd7+', by: 'opponent', fen_before: ending.moves[0]!.fen })];
  const known = { ...KNOWN, review: { ...review, start_fen: ending.start, moments: [{ ply: 1 }, { ply: 2 }], moves } as unknown as GameReview };
  const asks = (cursor: number) => {
    const board = at(cursor, { line: { ...ending, cursor } });
    return offersOf(board, known, inThread(board))!.options.map(({ message }) => message);
  };
  expect(asks(1)).toContain('Why is 34...Kf7 bad?');
  expect(asks(2)).toContain('Why is 35.Rd7+ good?');
});

test('a question that was asked is not offered again', () => {
  const asked = { kind: 'user', id: 'u', text: 'Why is 1...e4 bad?', createdAt: '', board: { fen: LINE.moves[1]!.fen } } as unknown as TranscriptItem;
  expect(labels(at(2), [asked])).toEqual(['Moment 1 of 2', 'Next moment']);
  expect(labels(at(3), [asked])).toContain('Why is it bad?');
});

test('nothing is offered over a move that is being tried again', () => {
  expect(labels(at(2, { retry: 3 }))).toBeNull();
  expect(labels(at(3, { trial: { line: LINE, before: null, retryOf: 3, judged: null, find: null, lead: 0 } }))).toBeNull();
});

test('after another try at a move there is what it runs into, and another', () => {
  const trial = (judged: object) => ({ line: LINE, before: null, retryOf: 3, judged: judged as never, find: null, lead: 0 });
  const tried = (label: string, set: object = {}, toSee: readonly number[] = []) => labels(at(2, { subject: { ...subject, toSee }, trial: trial({ label, mark: null, played: false, reply_line: [{ uci: 'd7d5' }], ...set }) }));
  expect(tried('Mistake')).toEqual([null, 'Show me what happens', 'Let me try another move']);
  expect(tried('Blunder', { played: true })).toEqual([null, 'Let me try another move']);
  expect(tried('Good', {}, [2])).toEqual([null, 'Let me try another move', 'Show me moment 1']);
  // Nothing is left to find once the best move was found.
  expect(tried('Best', {}, [2])).toEqual([null, 'Show me moment 1']);
  expect(tried('Best')).toEqual([null, 'Puzzles from this game', 'Play it on from here', 'Look at another game']);
  // It was tried on the page of progress, where there is more of it.
  const there = (label: string) => labels(at(2, { subject: { ...subject, toSee: [2] }, from: 'progress', trial: trial({ label, mark: null, played: false, reply_line: [] }) }));
  expect(there('Best')).toEqual([null, 'Back to Progress', 'Show me moment 1']);
  expect(there('Mistake')).toEqual([null, 'Let me try another move', 'Back to Progress']);
});

test('a sacrifice is asked about with the move that led to it', () => {
  const played = { ...review, moves: [move(1, { uci: 'e2e4', fen_before: START_FEN }), move(2, { mark: 'brilliant', uci: 'c7c6', fen_before: LINE.moves[0]!.fen })] } as GameReview;
  const offers = offersOf(at(2), { ...KNOWN, review: { ...played, moments: [{ ply: 2 }] } as unknown as GameReview }, inThread(at(2)))!;
  expect(offers.options[0]).toMatchObject({ label: 'Why is it brilliant?', act: { kind: 'brilliant', move: { fen: LINE.moves[0]!.fen, uci: 'c7c6', before: { lead_in: 'e2e4', fen_before_lead_in: START_FEN } } } });
});

test('a Stockfish that did not start can be started where its move is waited for', () => {
  const game = gameFrom('b', {});
  const waits = { ...game, line: lineFrom(START_FEN, [{ uci: 'e2e4' }], 'me') };
  expect(startOffers(waits, true)!.options).toMatchObject([{ label: 'Try again', act: { kind: 'start' } }]);
  expect([startOffers(waits, false), startOffers(game, true), startOffers(resign(waits), true)]).toEqual([null, null, null]);
});

test('a game against Stockfish that is over can be asked about once', () => {
  const LONG = lineFrom(START_FEN, ['e2e4', 'c7c6', 'd2d4', 'd7d5', 'b1c3', 'd5e4', 'c3e4', 'g8f6', 'e4g5', 'h7h6'].map((uci) => ({ uci })), 'me');
  const over = resign({ ...gameFrom('b', {}), line: LONG });
  expect(labels(over)).toEqual([null, 'Which of my moves cost the most?']);
  expect(labels(resign({ ...gameFrom('b', {}), line: LINE }))).toBeNull();
  expect(labels(over, [{ kind: 'user', id: 'u', text: 'Which of my moves cost the most?', createdAt: '' }])).toBeNull();
  expect(labels({ ...gameFrom('b', {}), line: LONG })).toBeNull();
  // Once it is said which move that was, there is only why, and nothing where none was bad.
  const knows = (...costs: readonly string[]) => labels(over, [], { ...KNOWN, costs: costs.map((move) => ({ move, before: 60, after: 20 })) });
  expect(knows('5.Ng5', '3.Nc3')).toEqual([null, 'Why is 5.Ng5 bad?']);
  expect(knows()).toBeNull();
});

describe('what a step of the path began leads on along the path', () => {
  const PAWNS = '4k3/pppppppp/8/8/8/8/PPPPPPPP/4K3 w - - 0 1';
  const game: PathDo = { kind: 'play', label: 'Pawns only', done: true, start: { title: 'Pawns only', fen: PAWNS, color: 'white', level: 1, goal: null } };
  const pins: PathDo = { kind: 'puzzles', label: '8 puzzles: Pin', done: false, start: { count: 8, theme: 'pin' } };
  const rook: PathDo = { kind: 'walk', label: 'The lesson: The rook', done: false, start: { note: 'first-steps/2-rook', how: 'together' } };
  const path = (next: number | null, now = 'pawn', puzzles: PathDo = pins) => ({ ...KNOWN, path: { now, steps: [{ id: 'pawn', title: 'The pawn', next, do: [game, puzzles] }, { id: 'rook', title: 'The rook.', next: 0, do: [rook] }] } as unknown as Path });
  const over = resign({ ...gameFrom('b', { fen: PAWNS, title: 'Pawns only' }), line: lineFrom(PAWNS, [{ uci: 'e2e4' }], 'me') });
  const set = (...themes: string[]) => newBoard('s', { kind: 'puzzles', id: 's', title: null, count: 1, done: 0, resume: null, waits: null, session: { set: { id: 's', title: 'The pawn (2)', puzzles: [{ id: 'here', themes }], endless: false }, index: 1, puzzle: null, progress: { version: 1, results: { a: { result: 'solved' } } } } } as unknown as Subject);

  test('to the next thing of the same step, and then to the next step', () => {
    expect(labels(over, [], path(1))).toEqual([null, 'Next: 8 puzzles, Pin']);
    expect(labels(over, [], path(null, 'rook'))).toEqual([null, 'Next step: The rook']);
    expect(labels(set('pin', 'short'), [], path(null, 'rook'))!.slice(0, 2)).toEqual([null, 'Next step: The rook']);
    expect(offersOf(over, path(null, 'rook'), inThread(over))!.options[0]!.act).toEqual({ kind: 'path', what: rook });
  });

  test('from any set, and from a mixed one, which has the name of its step, to more of that', () => {
    expect(labels(set('fork'), [], path(1, 'rook'))).toEqual([null, 'Next step: The rook', 'Three more like these', 'Put a set together']);
    const mixed = { ...pins, start: { count: 8, theme: 'pin', mixed: true, title: 'The pawn' } } as PathDo;
    expect(labels(set('fork'), [], path(1, 'rook', mixed))).toContain('Next: 8 puzzles, Pin');
  });

  test('but what was made for the set, what is due and what was left in the talk come before it', () => {
    const due = (count: number, puzzle_id = 'old') => ({ ...path(null, 'rook'), again: { due: count, first: { puzzle_id } } as TrainingOptions['again'] });
    const next = (known: Known, ...others: readonly Board[]) => afterSet(done, known, inThread(done, [], ...others));
    const [done, left] = [set('fork'), { ...gameFrom('mine', { level: 3 }), line: LINE }];
    /** With the one that is due in this set, and how that went. */
    const once = (result: string, at: number) => {
      const subject = done.subject as PuzzlesSubject;
      const session = { ...subject.session!, progress: { version: 1, results: { here: { result, at } } } } as unknown as PuzzlesSubject['session'];
      return afterSet({ ...done, subject: { ...subject, session } }, due(1, 'here'), inThread(done));
    };
    const made = newBoard('two', { ...done.subject, id: 'two', session: null } as unknown as Subject);
    expect(next(path(null, 'rook'), left)).toMatchObject({ label: 'Back to your game', act: { kind: 'board', id: 'mine' } });
    expect(next(due(1), left)).toMatchObject({ label: 'Next: one that comes back today', act: { what: { start: { count: 1, again: true } } } });
    expect(next(due(3), left, made)).toMatchObject({ label: 'Start them', act: { kind: 'board', id: 'two' } });
    // One sitting of them, and none that was skipped or solved in this set a moment ago.
    expect(next(due(40))).toMatchObject({ act: { what: { start: { count: 10 } } } });
    for (const result of ['skipped', 'solved']) expect(once(result, Date.now())!.label).toBe('Next step: The rook');
    // What got away in it yesterday is due today, and the page is still open there.
    expect(once('failed', Date.now() - 86_400_000)!.label).toBe('Next: one that comes back today');
    expect(next(path(null, 'nothing'))).toBeNull();
  });

  test('and not to the game that was just played, or from any other game', () => {
    expect(labels(over, [], path(0))).toBeNull();
    expect(labels(over, [], path(null))).toBeNull();
    expect(labels(resign({ ...gameFrom('b', {}), line: LINE }), [], path(1))).toBeNull();
  });
});

test('an opening lesson leads from one line to the next', () => {
  const line = (id: string, name: string, drills = 0) => ({ id, name, drills, last_mistakes: drills ? 0 : null, moves: [{ uci: 'e2e4', san: 'e4', by: 'you' }] }) as unknown as LessonLine;
  const [main, other, third] = [line('a', 'Main line', 1), line('b', 'If they play 3...d6'), line('c', 'If they take')];
  const known = { ...KNOWN, lesson: { id: 'vienna', lines: [main, other, third] } as unknown as Lesson };
  const on = (set: object) => newBoard('b', { kind: 'lesson', id: 'vienna', name: null, count: 3, done: 1, branch: 'a', drill: null, ...set } as Subject);
  expect(labels(on({}), [], known)).toEqual([null, 'Let me play this line from memory', 'If they play 3...d6', 'All its lines']);
  expect(labels(on({ drill: startDrill(main!) }), [], known)).toBeNull();
  expect(labels(on({ drill: { ...startDrill(main!), at: 1 } }), [], known)).toEqual([null, 'Play the next one: If they play 3...d6', 'All its lines']);
});

describe('a lesson on the board', () => {
  const walk = { status: 'going', board: { id: 'e', kind: 'find_move', prompt: 'What now?' } } as unknown as WalkSubject['walk'];
  const lesson = (set: Partial<WalkSubject> = {}) => newBoard('w', { kind: 'walk', id: 'w', title: '', walk, from: 0, going: false, trying: null, reply: null, ...set });
  const reply = { result: 'wrong', says: '', line: [{ uci: 'e2e4' }, { uci: 'e7e5' }], arrows: [], highlights: [], tries: 1, choices: null } as unknown as WalkSubject['reply'];

  test('shows what a wrong try runs into', () => {
    expect(labels(lesson())).toBeNull();
    expect(labels(lesson({ reply }))).toEqual([null, 'Show me what happens']);
    expect(labels(lesson({ reply: { ...reply!, line: [] } }))).toBeNull();
  });

  test('is one press away from any other board of its thread', () => {
    expect(labels(freeBoard('b'), [], KNOWN, lesson())).toEqual([null, 'Back to the lesson']);
    expect(labels(at(2), [], KNOWN, lesson())!.at(-1)).toBe('Back to the lesson');
    expect(labels(freeBoard('b'), [], KNOWN, lesson({ walk: { ...walk!, status: 'done' } }))).toBeNull();
    // From another lesson it goes by its name.
    const knight = newBoard('k', { ...(lesson().subject as WalkSubject), id: 'k', title: 'The knight', walk: { ...walk!, status: 'done' } });
    expect(labels(knight, [], KNOWN, lesson({ title: 'The pawn' }))).toEqual([null, 'Back to the pawn']);
  });
});

test('a position gets questions that are true of it', () => {
  expect(questionsAbout(START_FEN, 'white')).toEqual([]);
  // The queen attacks the knight on e5, and nothing guards it.
  expect(questionsAbout('rnb1kbnr/pppp1ppp/8/4N1q1/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 4', 'white')[0]).toBe('Is my knight on e5 in danger?');
  // The bishop attacks Black's queen, and it is White's move.
  expect(questionsAbout('rnb1kbnr/pppp1ppp/8/4p1q1/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3', 'white')).toContain('Can I take the queen on g5?');
  expect(questionsAbout('rnbqkbnr/ppppp1pp/8/5p1Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2', 'black')[0]).toBe('What is the best way out of check?');
  expect(questionsAbout('r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', 'white')).toContain('Should I castle now?');
  expect(questionsAbout('8/8/8/4k3/8/8/4P3/4K3 w - - 0 1', 'white')).toEqual(['Is this ending won?', 'What is my plan here?']);
  expect(questionsAbout('8/8/8/4k3/8/8/4P3/4K3 b - - 0 1', 'white')).toEqual(['Is this ending won?', 'What does Black want here?']);
  expect(questionsAbout('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1', 'white')).toEqual([]);
});

test('questions about a position are offered on a board that was set up, and go once something was said', () => {
  const set = freeBoard('b', { line: { start: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1', moves: [], cursor: 0 } });
  expect(labels(set)).toEqual([null, 'Is this ending won?', 'What is my plan here?']);
  expect(labels(set, [{ kind: 'notice', id: 'n', text: '', createdAt: '' } as TranscriptItem])).toBeNull();
  expect(labels(freeBoard('b'))).toBeNull();
});

describe('around a game', () => {
  const played = { ...review, opening_played: 'Vienna Game: Stanley Variation' } as unknown as GameReview;

  test('its opening leads to a lesson while the moves are those of the book', () => {
    const book = { ...played, moves: [move(1, { mark: 'book' }), ...review.moves.slice(1)] } as unknown as GameReview;
    for (const cursor of [0, 1]) expect(labels(at(cursor), [], { ...KNOWN, review: book })).toContain('Teach me the Vienna Game');
    expect(labels(at(1), [], { ...KNOWN, review: { ...book, moves: review.moves } as unknown as GameReview })).not.toContain('Teach me the Vienna Game');
    const offer = offersOf(at(0), { ...KNOWN, review: book }, inThread(at(0)))!.options.at(-1);
    expect(offer).toMatchObject({ act: { kind: 'opening', name: 'Vienna Game: Stanley Variation', title: 'The Vienna Game' } });
  });

  test('a mistake of a kind that has puzzles leads to them, and never one of the opponent', () => {
    const ideas = [{ pattern: 'missed_tactic', title: 'Missed a tactic', meaning: '' }];
    const first = review.moments[0]!.ply;
    const with_ = (by: 'you' | 'opponent') =>
      ({ ...review, moments: review.moments.map((one) => ({ ...one, pattern: 'Missed a tactic' })), moves: review.moves.map((one) => (one.ply === first ? { ...one, by, label: 'Blunder' } : one)) }) as unknown as GameReview;
    expect(labels(at(first), [], { ...KNOWN, ideas, review: with_('you') })).toContain('Puzzles on this idea');
    expect(labels(at(first), [], { ...KNOWN, ideas, review: with_('opponent') })).not.toContain('Puzzles on this idea');
    expect(labels(at(first), [], { ...KNOWN, review: with_('you') })).not.toContain('Puzzles on this idea');
  });

  test('one that nobody has looked at can be looked at, where there is a computer for it', () => {
    const early = { analysed: false, moments: [], moves: [], opening_played: 'Vienna Game' } as unknown as GameReview;
    const job = { kind: 'game', status: 'running' } as Job;
    expect(labels(at(0), [], { ...KNOWN, review: early })).toEqual([null, 'Look at it now', 'Teach me the Vienna Game']);
    expect(labels(at(2), [], { ...KNOWN, review: early })).toEqual([null, 'Look at it now']);
    expect(labels(at(2), [], { ...KNOWN, review: early, job })).toBeNull();
    expect(labels(at(2), [], { ...KNOWN, review: early, job: { ...job, status: 'failed' } })).toEqual([null, 'Try it again']);
    expect(labels(at(2), [], { ...KNOWN, review: early, analyses: false })).toBeNull();
  });
});
