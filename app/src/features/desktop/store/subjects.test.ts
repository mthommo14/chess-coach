import type { GameReview, Lesson, LessonLine, LessonMove, Puzzle, PuzzleSet } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../../dev/fixtures/puzzles.json';

import { sentOf } from './carry';
import { boardForCoach } from './forCoach';
import { makeShow, showEvent, startShow, startTrial } from './layers';
import { step } from './line';
import { freeBoard, START_FEN, type Board } from './model';
import { canMove, move } from './moves';
import { engineMove, gameFrom, playFen, positionBoard } from './play';
import { conceals, contextOf, controllerOf, failedOf, isGone, isLoading, stripOf, wayBack } from './status';
import {
  actOnPuzzle, answerWhole, beginDrill, chooseBranch, drillAnswer, drillOf, gameBoard, gameLoaded, isUnsolved, lessonBoard, lessonLoaded, missOf, openPuzzle, pickPuzzle, playedBoard, puzzleAgain, sessionOf, setBoard, setLoaded, sharedMoves,
} from './subjects';
import { readThread } from './persist';
import { makeThread } from './threads';

const PUZZLES = fixtures as unknown as Puzzle[];
const FORK = PUZZLES.find((one) => one.id === 'mine:143211223344:21:missed_chance')!; // Ne7+ Kh8 Nxc8
const OTHER = PUZZLES.find((one) => one.id === 'lichess:01K7p')!;
const SET = { id: 's1', title: 'My games', count: 2, attempted: 0, puzzles: [FORK, OTHER] } as unknown as PuzzleSet;
const opened = () => actOnPuzzle(setLoaded(setBoard('p', 's1'), SET, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });

/** The board as another device has it, which has no results of the set. */
const elsewhere = (board: Board) => setLoaded(readThread(JSON.parse(JSON.stringify(sentOf(makeThread('t', 'teal', [board])))))!.thread.boards[0]!, SET, EMPTY_PROGRESS, 9000);

test('a puzzle that was solved on another device is solved here too, with what counted against it', () => {
  const tried = actOnPuzzle(move(opened(), 'd5c7', 0), { type: 'auto_move_played', now: 0 });
  const half = elsewhere(tried);
  expect(sessionOf(half)).toMatchObject({ puzzle: { phase: 'intro', mistakes: 1 }, progress: { started: { id: FORK.id, mistakes: 1 } } });
  const solved = FORK.solution.slice(0, 3).reduce((board, one, at) => (at % 2 === 0 ? move(board, one.uci, 0) : actOnPuzzle(board, { type: 'auto_move_played', now: 0 })), opened());
  expect(sessionOf(solved)!.puzzle!.phase).toBe('solved');
  const there = elsewhere(solved);
  expect(sessionOf(there)).toMatchObject({ index: 0, puzzle: { phase: 'solved' }, progress: { results: { [FORK.id]: { result: 'solved', firstTry: true } } } });
  expect(there.line).toEqual(solved.line);
  // The next one can be opened, and nothing is sent once more.
  expect(sessionOf(openPuzzle(there, 1, 9000))!.index).toBe(1);
});

const lessonMove = (uci: string, san: string, by: 'you' | 'opponent'): LessonMove => ({ uci, san, by, note: null, win: 50, popularity: null, games: 0, source: 'book' });
const START = [lessonMove('e2e4', 'e4', 'you'), lessonMove('e7e5', 'e5', 'opponent')];
const branch = (id: string, ...moves: LessonMove[]): LessonLine => ({ id, name: id, drills: 0, last_mistakes: null, moves: [...START, ...moves] });
const VIENNA = branch('vienna', lessonMove('b1c3', 'Nc3', 'you'), lessonMove('g8f6', 'Nf6', 'opponent'));
const LESSON = { id: 'l1', side: 'white', opening: { name: 'Vienna Game', eco: 'C25' }, lines: [VIENNA, branch('italian', lessonMove('g1f3', 'Nf3', 'you'))] } as unknown as Lesson;
const learning = () => lessonLoaded(lessonBoard('l', { id: 'l1' }), LESSON, VIENNA);

const REVIEW = {
  id: 'g1', analysed: true, time_class: 'rapid', outcome: 'lost', color: 'white', opponent: 'example_friend', players: null, start_fen: START_FEN, line: [], ended_at: '2026-12-20T10:00:00Z', moments: [{ ply: 2 }, { ply: 3 }],
  moves: [
    { uci: 'e2e4', san: 'e4', by: 'you' },
    { uci: 'e7e5', san: 'e5', by: 'opponent' },
    { uci: 'd1h5', san: 'Qh5', by: 'you' },
  ].map((one, index) => ({ ...one, label: 'Good', mark: null, stop: false, ply: index + 1, fen_before: index === 0 ? START_FEN : '' })),
} as unknown as GameReview;
const reviewed = () => gameLoaded(gameBoard('g', REVIEW), REVIEW);

test('a board says that it is loading until there is something on it', () => {
  for (const board of [gameBoard('g', REVIEW), setBoard('p', 's1'), lessonBoard('l', { id: 'l1' })]) {
    expect(isLoading(board)).toBe(true);
    expect(stripOf(board).left).toMatch(/^Getting the /);
    expect(stripOf(board, { gone: isGone(board, true) })).toMatchObject({ left: expect.stringMatching(/ no longer here$/), right: null });
    expect(isGone(board, false)).toBe(false);
  }
  for (const board of [reviewed(), opened(), learning()]) expect(isLoading(board)).toBe(false);
});

test('a board whose game, puzzles or lesson could not be read says why, and what is on it already is left alone', () => {
  const REFRESHING = 'The data is being refreshed. Try again in a moment.';
  for (const board of [gameBoard('g', REVIEW), setBoard('p', 's1'), lessonBoard('l', { id: 'l1' })]) {
    expect(failedOf(board, null)).toBeNull();
    expect(stripOf(board, { failed: failedOf(board, REFRESHING) })).toMatchObject({ left: REFRESHING, right: null });
  }
  for (const board of [reviewed(), opened(), learning()]) expect(failedOf(board, REFRESHING)).toBeNull();
});

test('a game that is missing is gone when it was looked at before, and else it can be too new', () => {
  const { subject, ...board } = reviewed();
  expect(isGone({ ...board, subject }, true)).toBe(true);
  expect(isGone({ ...board, subject: { ...subject, moments: null } as typeof subject }, true)).toBe(false);
});

describe('a finished game', () => {
  test('opens at its first moment, whoever played it, and keeps its place after that', () => {
    const board = reviewed();
    expect(board.line.cursor).toBe(2);
    expect(contextOf(board)).toBe('1...e5');
    const on = step(board, 1);
    expect(gameLoaded(on, REVIEW)).toBe(on);
    expect(gameLoaded(on, REVIEW, 1).line.cursor).toBe(1);
  });

  test('counts the moments that have not been on the board yet', () => {
    const left = (board: Board) => (board.subject.kind === 'game' ? board.subject.toSee : null);
    expect(left(reviewed())).toEqual([3]);
    expect(left(step(reviewed(), 1))).toEqual([]);
    expect(left(gameLoaded(gameBoard('g', REVIEW), REVIEW, 1))).toEqual([2, 3]);
  });

  test('that is not analysed has its moves from the start, and learns its moments where it stands', () => {
    const line = REVIEW.moves.map(({ uci, san }) => ({ uci, san }));
    const early = { ...REVIEW, analysed: false, moments: [], moves: [], line } as unknown as GameReview;
    const board = gameLoaded(gameBoard('g', early), early);
    expect(board.line).toMatchObject({ cursor: 0, moves: [{ san: 'e4', by: 'me' }, { san: 'e5', by: 'engine' }, { san: 'Qh5', by: 'me' }] });
    expect(board.subject).toMatchObject({ ready: true, toSee: null });
    const later = gameLoaded(step(board, 2), REVIEW);
    expect(later.line.cursor).toBe(2);
    expect(later.subject).toMatchObject({ toSee: [3] });
    // One that was pasted has them before the server does.
    const pasted = playedBoard('g', REVIEW, START_FEN, line);
    expect(pasted.line).toEqual(board.line);
    expect(gameLoaded(pasted, early)).toBe(pasted);
  });

  test('shows its moments as they come, and those that were looked at stay looked at', () => {
    const line = REVIEW.moves.map(({ uci, san }) => ({ uci, san }));
    const upTo = (plies: number, ...moments: number[]) => ({ ...REVIEW, analysed: false, line, moves: REVIEW.moves.slice(0, plies), moments: moments.map((ply) => ({ ply })) }) as unknown as GameReview;
    const start = playedBoard('g', REVIEW, START_FEN, line);
    const quiet = gameLoaded(start, upTo(1));
    expect(quiet.subject).toMatchObject({ moments: [], toSee: [] });
    const first = gameLoaded(quiet, upTo(2, 2));
    expect(first.line).toBe(start.line);
    expect(first.subject).toMatchObject({ moments: [2], toSee: [2] });
    const seen = step(first, 2);
    expect(seen.subject).toMatchObject({ toSee: [] });
    expect(gameLoaded(seen, upTo(2, 2))).toBe(seen);
    const more = gameLoaded(seen, upTo(3, 2, 3));
    expect(more.subject).toMatchObject({ moments: [2, 3], toSee: [3] });
    // A costlier one took its place, and in the end nothing is asked twice.
    expect(gameLoaded(more, upTo(3, 3)).subject).toMatchObject({ moments: [3], toSee: [3] });
    expect(gameLoaded(more, { ...REVIEW, moments: [{ ply: 2 }, { ply: 3 }] } as unknown as GameReview).subject).toMatchObject({ toSee: [3] });
    // One that comes up where the player is looking at that moment is on the board already.
    expect(gameLoaded(step(quiet, 2), upTo(2, 2)).subject).toMatchObject({ moments: [2], toSee: [] });
  });

  test('from a set-up position has the player on the side that moves first there', () => {
    const start = '8/8/4k3/8/8/4K3/4P3/8 b - - 0 40';
    const board = playedBoard('g', { ...REVIEW, color: 'black' }, start, [{ uci: 'e6e5', san: 'Ke5' }, { uci: 'e3f3', san: 'Kf3' }]);
    expect(board.line).toMatchObject({ start, moves: [{ san: 'Ke5', by: 'me' }, { san: 'Kf3', by: 'engine' }] });
    expect(contextOf(step(board, 1))).toBe('40...Ke5');
  });

  test('of others is called by who played it', () => {
    const board = gameLoaded(gameBoard('g', REVIEW), { ...REVIEW, players: 'Alex against Sam' });
    expect(stripOf(board, { review: REVIEW }).left).toBe('Alex against Sam');
  });

  test('that was opened by its id alone is turned to the player\'s side once it is known', () => {
    const black = { ...REVIEW, color: 'black' } as GameReview;
    expect(gameLoaded(gameBoard('g', { ...REVIEW, opponent: undefined }), black)).toMatchObject({ side: 'black', orientation: 'black', subject: { opponent: 'example_friend' } });
  });

  test('is told to the coach by its id and move, on the player\'s own side', () => {
    const told = boardForCoach({ ...reviewed(), orientation: 'black' });
    expect(told).toMatchObject({ mode: 'free', game: { game_id: 'g1', ply: 2 }, orientation: 'white', moves: [], start_fen: told.fen });
  });
});

describe('a puzzle', () => {
  test('counts a wrong move, leaves the board as it was and asks again', () => {
    const board = opened();
    const missed = move(board, 'd5c7', 0);
    expect(missed.line.moves).toEqual(board.line.moves);
    expect(missOf(missed)!.san).toBe('Nc7');
    expect(stripOf(missed).left).toBe('Not that one. Your move');
    expect(missOf(move(missed, 'd5e7', 0))).toBeNull();
  });

  test('a trial never counts', () => {
    const board = opened();
    const tried = move(startTrial(board), 'd5c7', 0);
    expect(tried.subject).toBe(board.subject);
    expect(conceals(tried)).toBe(true);
    expect(wayBack(tried)).toBe('Back to the puzzle');
  });

  test('hides the engine\'s line until it is asked for or the puzzle is over', () => {
    const board = opened();
    expect(conceals(board)).toBe(true);
    expect(conceals({ ...board, revealed: true })).toBe(false);
    expect(isUnsolved(actOnPuzzle(board, { type: 'reveal', now: 1 }))).toBe(false);
  });

  test('a line shown by the coach that plays the answer counts as having seen it', () => {
    const board = opened();
    const show = makeShow({ kind: 'line', title: '', start: FORK.fen, steps: [{ uci: 'd5e7', san: 'Ne7+', says: null, attacks: [], cp: null }] }, true);
    expect(isUnsolved(startShow(board, show))).toBe(false);
  });

  test('only a puzzle already done, or the one to do next, opens', () => {
    const board = opened();
    expect(openPuzzle(board, 1, 0)).toBe(board);
    const skipped = actOnPuzzle(board, { type: 'skip', now: 1 });
    expect(contextOf(openPuzzle(skipped, 1, 0))).toMatch(/^Puzzle 2/);
  });

  test('one further on can be picked, and the set comes back to those it passed over', () => {
    const picked = pickPuzzle(opened(), 1, 0);
    expect(contextOf(picked)).toMatch(/^Puzzle 2/);
    const done = actOnPuzzle(picked, { type: 'skip', now: 1 });
    expect(sessionOf(openPuzzle(done, 2, 2))!.index).toBe(0);
    // One picked where the set stands already is left as it is.
    expect(pickPuzzle(picked, 1, 3)).toBe(picked);
  });

  test('played once more counts for nothing, and its first result stays', () => {
    const solved = [0, 1].reduce((board) => actOnPuzzle(board, { type: 'reveal', now: 1 }), opened());
    let done = solved;
    for (let guard = 0; guard < 9 && isUnsolved(done) === false && sessionOf(done)!.puzzle!.phase === 'revealing'; guard += 1) done = actOnPuzzle(done, { type: 'auto_move_played', now: 2 });
    const first = sessionOf(done)!;
    expect(first.progress.results[FORK.id]).toMatchObject({ result: 'failed' });
    const again = move(actOnPuzzle(puzzleAgain({ ...done, subject: { ...done.subject, session: { ...first, pendingAttempt: null } } as Board['subject'] }, 3), { type: 'lead_in_played', now: 3 }), 'd5e7', 4);
    const last = actOnPuzzle(again, { type: 'skip', now: 5 });
    expect(sessionOf(last)!.progress.results).toEqual(first.progress.results);
    expect(sessionOf(last)!.pendingAttempt).toBeNull();
  });

  test('an answer that plays can be stopped: the rest is there to step through, and it counts as shown', () => {
    const playing = actOnPuzzle(actOnPuzzle(opened(), { type: 'reveal', now: 1 }), { type: 'auto_move_played', now: 2 });
    expect(stripOf(playing).left).toBe('The answer');
    const stopped = answerWhole(playing, 3);
    expect(stopped.line.cursor).toBe(playing.line.cursor);
    expect(stopped.line.moves.length).toBe(1 + FORK.solution.length);
    expect(sessionOf(stopped)).toMatchObject({ puzzle: { phase: 'failed' }, pendingAttempt: { puzzle_id: FORK.id, result: 'failed' } });
    // And nobody has to see it to its end before the next one.
    expect(contextOf(openPuzzle(stopped, 1, 4))).toMatch(/^Puzzle 2/);
    expect(answerWhole(opened(), 3)).toEqual(opened());
  });

  test('is told with its wrong tries', () => {
    expect(boardForCoach(move(opened(), 'd5c7', 0))).toMatchObject({ mode: 'puzzle', puzzle: { set_id: 's1', index: 0, status: 'solving', wrong_moves: [{ uci: 'd5c7' }] } });
  });
});

describe('a lesson', () => {
  test('opens on the opening itself, and the lesson\'s move goes on along the line', () => {
    const board = learning();
    expect(sharedMoves(LESSON)).toBe(2);
    expect(board.line.cursor).toBe(2);
    expect(move(board, 'b1c3', 0)).toMatchObject({ trial: null, line: { cursor: 3 } });
    expect(move(board, 'd1h5', 0).trial!.line.moves).toHaveLength(1);
  });

  test('a drill waits for the player and answers for the other side', () => {
    let board = beginDrill(learning(), VIENNA);
    expect(stripOf(board)).toMatchObject({ left: 'Your move', side: 'white', right: null });
    board = move(board, 'd2d4', 0);
    expect(board.line.moves).toHaveLength(0);
    expect(stripOf(board).left).toBe('The line goes another way. Your move');
    expect(boardForCoach(board).lesson).toMatchObject({ part: 'drill', finished: false, wrong_moves: [{ fen: START_FEN, uci: 'd2d4', san: 'd4' }] });
    board = move(board, 'e2e4', 0);
    expect(canMove(board)).toBe(false);
    expect(drillAnswer(board).line.moves).toHaveLength(2);
    expect(drillOf(chooseBranch(board, LESSON, VIENNA))).toBeNull();
  });
});

describe('who has the pieces, and whose turn it is', () => {
  const play = freeBoard('a');
  const show = makeShow({ kind: 'why', title: '', start: START_FEN, steps: ['e2e4', 'e7e5'].map((uci) => ({ uci, san: uci, says: null, attacks: [], cp: null })) }, true);

  test('only the player, until the coach shows something', () => {
    expect(controllerOf(play)).toBe('you');
    expect(controllerOf(startTrial(play))).toBe('you');
    expect(controllerOf(startShow(play, show))).toBe('coach');
  });

  test('is said over the board', () => {
    expect(stripOf(play)).toMatchObject({ left: 'White to move', side: 'white', right: 'engine' });
    const one = move(play, 'e2e4', 0);
    // The same whoever has the move: that Stockfish thinks is said in the bar.
    expect(stripOf(one)).toMatchObject({ left: 'Stockfish', side: 'black', right: { says: 'Evaluation hidden while you play' } });
    expect(stripOf(engineMove(one, playFen(one), 'e7e5', 4))).toMatchObject({ left: 'Stockfish, step 4', right: { says: 'Evaluation hidden while you play' } });
    expect(stripOf(move(startTrial(play), 'e2e4', 0))).toMatchObject({ left: 'Just trying. Nothing here counts.', right: 'engine' });
    expect(stripOf({ ...reviewed(), retry: 3 })).toMatchObject({ left: 'Your move again. The game went 2.Qh5', right: null });
    expect(stripOf(startShow(play, show))).toMatchObject({ who: 'coach', left: 'The coach is showing you' });
  });
});

test('a game played on goes to the coach with where it began and who played what', () => {
  const on = gameFrom('b', { fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', title: 'Rapid loss' });
  const one = move({ ...on, orientation: 'white' }, 'e7e5', 0);
  const two = engineMove(one, playFen(one), 'g1f3', 3);
  expect(boardForCoach(two)).toMatchObject({
    mode: 'free', game: null, orientation: 'black', start_fen: on.line.start,
    moves: [{ uci: 'e7e5', san: 'e5', by: 'me' }, { uci: 'g1f3', san: 'Nf3', by: 'engine' }],
  });
});

test('an answer to the coach carries the coach\'s own event', () => {
  const event = { id: 'e1', kind: 'find_move', fen: START_FEN, orientation: 'white', caption: '', arrows: [], highlights: [], prompt: '', answers: [], answer_kind: 'best', moves: [] } as const;
  const asked = move(showEvent(reviewed(), event, false), 'e2e4', 0);
  expect(boardForCoach(asked, null, { event_id: 'e1', uci: 'e2e4', san: 'e4' })).toMatchObject({ mode: 'find_move', event_id: 'e1', start_fen: START_FEN, moves: [{ uci: 'e2e4' }], answer: { uci: 'e2e4' } });
});

test('a set that was begun on another device goes on after the puzzle that is finished here', () => {
  const later = { ...SET, attempted: 1 };
  const begun = actOnPuzzle(setLoaded(setBoard('p', 's1'), later, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });
  const second = actOnPuzzle(begun, { type: 'skip', now: 0 });
  expect(sessionOf(second)!.index).toBe(1);
  // Past the last one is the summary, and the ones played elsewhere can be looked at.
  expect(sessionOf(openPuzzle(second, 2, 0))!.puzzle).toBeNull();
  expect(sessionOf(openPuzzle(second, 0, 0))!.index).toBe(0);
});

test('a set that is over opens at the end of its last puzzle', () => {
  const result = { firstTry: true, mistakes: 0, hints: 0 };
  const results = { [FORK.id]: { ...result, result: 'skipped' as const }, [OTHER.id]: { ...result, result: 'solved' as const } };
  const over = setLoaded(setBoard('p', 's1'), SET, { ...EMPTY_PROGRESS, results }, 0);
  expect(sessionOf(over)).toMatchObject({ index: 2, puzzle: null });
  // The move that led to it, and its solution.
  expect(over.line.moves).toHaveLength(1 + OTHER.solution.length);
  expect(over.line.cursor).toBe(over.line.moves.length);
  // What was solved on another device is not known here, so only where it began is.
  expect(setLoaded(setBoard('p', 's1'), { ...SET, attempted: 2 }, EMPTY_PROGRESS, 0).line.moves).toEqual([]);
});

test('a position of the player\'s own is told with every move made on it, whoever made it', () => {
  const alone = move(move(positionBoard('p', START_FEN), 'e2e4', 0), 'e7e5', 0);
  expect(boardForCoach(step(alone, -1))).toMatchObject({ mode: 'free', start_fen: START_FEN, moves: [{ uci: 'e2e4', by: 'me' }, { uci: 'e7e5', by: 'me' }] });
});

test('what the player drew is told, on the position it was drawn on', () => {
  const drawn = { fen: START_FEN, strokes: [{ from: 'g1', to: 'f3', tone: 'neutral' as const }, { from: 'e4', to: 'e4', tone: 'neutral' as const }] };
  const board = { ...positionBoard('p', START_FEN), drawn };
  expect(boardForCoach(board).drawn).toEqual({ arrows: [{ from: 'g1', to: 'f3' }], squares: ['e4'], crosses: [] });
  expect(boardForCoach(move(board, 'e2e4', 0)).drawn).toBeNull();
});
