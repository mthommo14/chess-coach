import { Chess } from 'chess.js';

import type { BoardEvent, Puzzle, PuzzleSet } from '@/api/types';
import { expectedMove } from '@/features/puzzle/puzzleMachine';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../dev/fixtures/puzzles.json';

import {
  aboutBoard,
  atPoint,
  boardForCoach,
  canMove,
  canReset,
  INITIAL_PRACTICE,
  isOnBoard,
  practiceReducer,
  replayBoard,
  shownFen,
  shownNote,
  showsEventMarks,
  START_FEN,
  type PracticeAction,
  type PracticeState,
} from './practiceModel';

const PUZZLES = fixtures as unknown as Puzzle[];
const byId = (id: string) => PUZZLES.find((puzzle) => puzzle.id === id)!;
const FORK = byId('mine:143211223344:21:missed_chance'); // lead-in Qc8, then Ne7+ Kh8 Nxc8
const SAFE = byId('mine:151177889900:6:safe_move');

const SET: PuzzleSet = {
  id: 'set_1',
  title: 'Forks',
  rationale: 'Because.',
  created_at: '2026-12-20T03:15:00Z',
  count: 2,
  attempted: 0,
  solved_first_try: 0,
  puzzles: [FORK, SAFE],
};

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

function event(overrides: Partial<BoardEvent>): BoardEvent {
  return {
    id: 'board_1',
    kind: 'position',
    fen: START_FEN,
    orientation: 'white',
    caption: 'The start.',
    arrows: [{ from: 'e2', to: 'e4', tone: 'good' }],
    highlights: ['e4'],
    moves: [],
    prompt: null,
    answers: [],
    answer_kind: null,
    ...overrides,
  };
}

const LINE = event({
  id: 'board_line',
  kind: 'line',
  moves: [
    { uci: 'e2e4', san: 'e4', note: 'The centre.' },
    { uci: 'e7e5', san: 'e5', note: null },
    { uci: 'g1f3', san: 'Nf3', note: 'Hits e5.' },
  ],
});
const FIND = event({
  id: 'board_find',
  kind: 'find_move',
  fen: '6k1/5ppp/8/8/8/8/5PPP/R3R1K1 w - - 0 1',
  prompt: 'Finish it.',
  answers: [
    { uci: 'a1a8', san: 'Ra8#', win: 100 },
    { uci: 'e1e8', san: 'Re8#', win: 100 },
  ],
  answer_kind: 'best',
});

function run(state: PracticeState, actions: readonly PracticeAction[]): PracticeState {
  return actions.reduce(practiceReducer, state);
}

const move = (uci: string): PracticeAction => ({ type: 'move', uci, now: 1000 });

describe('the board the coach is told about', () => {
  it('sends a free board with his moves and the position on screen', () => {
    const state = run(INITIAL_PRACTICE, [move('e2e4'), move('e7e5')]);
    expect(boardForCoach(state)).toEqual({
      mode: 'free',
      event_id: null,
      puzzle: null,
      game: null,
      orientation: 'white',
      start_fen: START_FEN,
      moves: [
        { uci: 'e2e4', san: 'e4', by: 'me' },
        { uci: 'e7e5', san: 'e5', by: 'me' },
      ],
      fen: shownFen(state),
      answer: null,
    });
  });

  it('sends only the moves played since the coach last saw the board', () => {
    let state = run(INITIAL_PRACTICE, [move('e2e4'), { type: 'mark_seen' }, move('e7e5')]);
    expect(boardForCoach(state)).toMatchObject({ start_fen: AFTER_E4, moves: [{ uci: 'e7e5', by: 'me' }] });
    // Stepping back and playing something else replaces what the coach saw after the branch.
    state = run(state, [{ type: 'mark_seen' }, { type: 'go', ply: 0 }, move('d2d4')]);
    expect(boardForCoach(state)).toMatchObject({ start_fen: START_FEN, moves: [{ uci: 'd2d4', by: 'me' }] });
  });

  it('sends the position on screen when he has stepped back', () => {
    const state = run(INITIAL_PRACTICE, [move('e2e4'), move('e7e5'), { type: 'step', delta: -1 }]);
    const board = boardForCoach(state);
    expect(board.fen).toBe(AFTER_E4);
    expect(board.moves).toHaveLength(2);
  });

  it('counts the coach line as seen, so only his own moves go back', () => {
    const state = run(INITIAL_PRACTICE, [{ type: 'board_event', event: LINE, id: 'a1' }]);
    expect(boardForCoach(state)).toMatchObject({ mode: 'line', event_id: 'board_line', moves: [] });
    const branched = run(state, [{ type: 'go', ply: 1 }, move('c7c5')]);
    expect(boardForCoach(branched)).toMatchObject({ start_fen: AFTER_E4, moves: [{ uci: 'c7c5', san: 'c5', by: 'me' }] });
  });

  it('describes a puzzle by set, place and how it went', () => {
    let state = practiceReducer(INITIAL_PRACTICE, { type: 'open_set', set: SET, progress: EMPTY_PROGRESS, restart: false, id: 'p1', now: 0 });
    state = run(state, [
      { type: 'puzzle', action: { type: 'lead_in_played', now: 10 } },
      move('d5f6'),
      { type: 'puzzle', action: { type: 'hint' } },
    ]);
    const board = boardForCoach(state);
    expect(board.mode).toBe('puzzle');
    expect(board.puzzle).toEqual({
      set_id: 'set_1',
      puzzle_id: FORK.id,
      index: 0,
      status: 'solving',
      wrong_moves: [{ fen: FORK.fen, uci: 'd5f6', san: 'Nxf6+' }],
      hints: 1,
      revealed: false,
    });
    expect(board.start_fen).toBe(FORK.fen_before_lead_in);
    expect(board.moves).toEqual([{ uci: FORK.lead_in!.uci, san: 'Qc8', by: 'puzzle' }]);
  });
});

describe('what the coach puts on the board', () => {
  it('shows a position with its arrows only at the start', () => {
    let state = practiceReducer(INITIAL_PRACTICE, { type: 'board_event', event: event({}), id: 'a1' });
    expect(state.activity.kind).toBe('position');
    expect(showsEventMarks(state)).toBe(true);
    state = practiceReducer(state, move('e2e4'));
    expect(showsEventMarks(state)).toBe(false);
    expect(state.moves[0]!.by).toBe('me');
  });

  it('plays a line out one move at a time, with its notes, and stops when he steps in', () => {
    let state = practiceReducer(INITIAL_PRACTICE, { type: 'board_event', event: LINE, id: 'a1' });
    expect(state).toMatchObject({ cursor: 0, autoplay: true });
    expect(state.moves.map((played) => played.by)).toEqual(['coach', 'coach', 'coach']);
    state = practiceReducer(state, { type: 'autoplay_step' });
    expect(shownNote(state)).toBe('The centre.');
    state = run(state, [{ type: 'autoplay_step' }, { type: 'autoplay_step' }]);
    expect(state).toMatchObject({ cursor: 3, autoplay: false });
    expect(shownNote(state)).toBe('Hits e5.');
    const stepped = practiceReducer(practiceReducer(INITIAL_PRACTICE, { type: 'board_event', event: LINE, id: 'a2' }), {
      type: 'step',
      delta: 1,
    });
    expect(stepped.autoplay).toBe(false);
  });

  it('following the line with the same move keeps the line', () => {
    let state = practiceReducer(INITIAL_PRACTICE, { type: 'board_event', event: LINE, id: 'a1' });
    state = practiceReducer(state, move('e2e4'));
    expect(state.moves).toHaveLength(3);
    expect(state.cursor).toBe(1);
  });

  it('resets a line to the coach moves and a position to its start', () => {
    let state = run(INITIAL_PRACTICE, [{ type: 'board_event', event: LINE, id: 'a1' }, { type: 'go', ply: 1 }, move('c7c5')]);
    expect(canReset(state)).toBe(true);
    state = practiceReducer(state, { type: 'reset' });
    expect(state.moves.map((played) => played.san)).toEqual(['e4', 'e5', 'Nf3']);
    expect(state.cursor).toBe(0);
    expect(canReset(state)).toBe(false);
  });

  it('grades his answer to a find-the-move and queues it for the coach', () => {
    let state = practiceReducer(INITIAL_PRACTICE, { type: 'board_event', event: FIND, id: 'f1' });
    state = practiceReducer(state, move('g1f1'));
    expect(state.activity).toMatchObject({ tries: [{ uci: 'g1f1', san: 'Kf1', correct: false }] });
    expect(state.pendingAnswer).toEqual({ event_id: 'board_find', uci: 'g1f1', san: 'Kf1' });
    expect(boardForCoach(state, state.pendingAnswer)).toMatchObject({
      mode: 'find_move',
      event_id: 'board_find',
      moves: [{ uci: 'g1f1', by: 'me' }],
      answer: { event_id: 'board_find', uci: 'g1f1' },
    });
    state = run(state, [{ type: 'answer_sent' }, { type: 'reset' }, move('e1e8')]);
    expect(state.activity).toMatchObject({ tries: [{ correct: false }, { uci: 'e1e8', correct: true }] });
    expect(state.pendingAnswer).toMatchObject({ uci: 'e1e8' });
    // Once solved, moves are play, not answers.
    state = run(state, [{ type: 'answer_sent' }, { type: 'reset' }, move('a1a8')]);
    expect(state.pendingAnswer).toBeNull();
    expect(state.activity).toMatchObject({ tries: [{}, {}] });
  });

  it('remembers the set it interrupted so he can go back to it', () => {
    let state = practiceReducer(INITIAL_PRACTICE, { type: 'open_set', set: SET, progress: EMPTY_PROGRESS, restart: false, id: 'p1', now: 0 });
    state = practiceReducer(state, { type: 'board_event', event: event({}), id: 'a1' });
    expect(state.suspended?.set.id).toBe('set_1');
    state = practiceReducer(state, { type: 'resume_set', id: 'p2', now: 5 });
    expect(state.activity.kind).toBe('puzzle');
    expect(state.suspended).toBeNull();
  });

  it('keeps a half-solved puzzle as it was while the coach uses the board', () => {
    let state = practiceReducer(INITIAL_PRACTICE, { type: 'open_set', set: SET, progress: EMPTY_PROGRESS, restart: false, id: 'p1', now: 0 });
    const puzzleOf = (of: PracticeState) => (of.activity.kind === 'puzzle' ? of.activity.session.puzzle! : of.suspended!.puzzle!);
    if (puzzleOf(state).phase === 'intro') state = practiceReducer(state, { type: 'puzzle', action: { type: 'lead_in_played', now: 1 } });
    const right = expectedMove(puzzleOf(state))!.uci;
    const wrong = new Chess(shownFen(state)).moves({ verbose: true }).find((one) => one.lan !== right && !one.san.endsWith('#'))!.lan;
    state = practiceReducer(state, { type: 'move', uci: wrong, now: 2 });
    const before = puzzleOf(state);
    expect(before.wrongMoves).toHaveLength(1);

    const elsewhere = practiceReducer(state, { type: 'board_event', event: event({}), id: 'a1' });
    expect(puzzleOf(practiceReducer(elsewhere, { type: 'resume_set', id: 'p2', now: 5 }))).toEqual(before);

    // "Why not that one?" is answered on the puzzle's own position. That is no hint.
    const asked = practiceReducer(state, { type: 'board_event', event: event({ fen: before.fen }), id: 'a1' });
    const back = practiceReducer(asked, { type: 'resume_set', id: 'p2', now: 5 });
    expect(puzzleOf(back)).toEqual(before);
    expect(shownFen(back)).toBe(before.fen);
    expect(back.moves).toEqual(before.played);
    expect(canMove(back)).toBe(true);
  });

  it.each([FORK, SAFE])('counts help when the coach plays the solution, not when it shows why a try was wrong: $id', (puzzle) => {
    const puzzleOf = (of: PracticeState) => (of.activity.kind === 'puzzle' ? of.activity.session.puzzle! : of.suspended!.puzzle!);
    const line = (fen: string, uci: string, id: string): PracticeAction => ({
      type: 'board_event',
      event: event({ id, kind: 'line', fen, moves: [{ uci, san: uci, note: null }] }),
      id,
    });
    const set = { ...SET, puzzles: [puzzle], count: 1 };
    let state = practiceReducer(INITIAL_PRACTICE, { type: 'open_set', set, progress: EMPTY_PROGRESS, restart: false, id: 'p1', now: 0 });
    if (puzzleOf(state).phase === 'intro') state = practiceReducer(state, { type: 'puzzle', action: { type: 'lead_in_played', now: 1 } });
    const { fen } = puzzleOf(state);
    const right = expectedMove(puzzleOf(state))!.uci;
    const answers = [right, ...puzzle.acceptable.map((move) => move.uci)];
    const wrong = new Chess(fen).moves({ verbose: true }).find((one) => !answers.includes(one.lan) && !one.san.endsWith('#'))!.lan;
    state = practiceReducer(state, move(wrong));

    const why = practiceReducer(state, line(fen, wrong, 'why'));
    expect(puzzleOf(why)).toMatchObject({ mistakes: 1, hints: 0, revealed: false });
    // The answer can also be given away later, with the coach's first line still on the board.
    for (const from of [state, why]) {
      const told = practiceReducer(from, line(fen, right, 'told'));
      expect(puzzleOf(told)).toMatchObject({ mistakes: 1, hints: 0, revealed: true });
      expect(told.suspended!.progress.started).toMatchObject({ hints: 0, revealed: true });
      const back = practiceReducer(told, { type: 'resume_set', id: 'p2', now: 5 });
      expect(puzzleOf(back)).toMatchObject({ phase: 'solving', revealed: true });
    }
  });

  it('flips the board and clears back to a free board', () => {
    let state = run(INITIAL_PRACTICE, [{ type: 'board_event', event: FIND, id: 'f1' }, { type: 'flip' }]);
    expect(state.orientation).toBe('black');
    state = practiceReducer(state, { type: 'clear', id: 'c1' });
    expect(state).toMatchObject({ activity: { kind: 'free', id: 'c1' }, start: START_FEN, moves: [] });
  });
});

describe('a puzzle set on the board', () => {
  const open = () =>
    practiceReducer(INITIAL_PRACTICE, { type: 'open_set', set: SET, progress: EMPTY_PROGRESS, restart: false, id: 'p1', now: 0 });

  it('copies the puzzle moves into the history and records the finished attempt once', () => {
    let state = run(open(), [
      { type: 'puzzle', action: { type: 'lead_in_played', now: 10 } },
      move('d5e7'),
      { type: 'puzzle', action: { type: 'auto_move_played', now: 20 } },
      move('e7c8'),
    ]);
    expect(state.moves.map((played) => played.by)).toEqual(['puzzle', 'me', 'puzzle', 'me']);
    if (state.activity.kind !== 'puzzle') throw new Error('not a puzzle');
    expect(state.activity.session.pendingAttempt).toMatchObject({ set_id: 'set_1', puzzle_id: FORK.id, result: 'solved', first_try: true });
    expect(state.activity.session.progress.results[FORK.id]).toMatchObject({ result: 'solved', firstTry: true });
    state = practiceReducer(state, { type: 'attempt_saved' });
    if (state.activity.kind !== 'puzzle') throw new Error('not a puzzle');
    expect(state.activity.session.pendingAttempt).toBeNull();
    expect(boardForCoach(state).puzzle?.status).toBe('solved');
  });

  it('lets him look back but not move until he is at the live position', () => {
    let state = run(open(), [{ type: 'puzzle', action: { type: 'lead_in_played', now: 10 } }, { type: 'step', delta: -1 }]);
    expect(canMove(state)).toBe(false);
    expect(practiceReducer(state, move('d5e7'))).toBe(state);
    state = practiceReducer(state, { type: 'step', delta: 1 });
    expect(canMove(state)).toBe(true);
  });

  it('moves on to the next puzzle and then to the summary', () => {
    let state = run(open(), [{ type: 'puzzle', action: { type: 'skip', now: 5 } }, { type: 'next_puzzle', id: 'p2', now: 6 }]);
    expect(state.activity).toMatchObject({ kind: 'puzzle', id: 'p2', session: { index: 1 } });
    state = run(state, [{ type: 'puzzle', action: { type: 'skip', now: 7 } }, { type: 'next_puzzle', id: 'p3', now: 8 }]);
    expect(state.activity).toMatchObject({ session: { index: 2, puzzle: null } });
    expect(boardForCoach(state).puzzle).toMatchObject({ puzzle_id: null, status: 'summary' });
    state = practiceReducer(state, { type: 'play_again', id: 'p4', now: 9 });
    expect(state.activity).toMatchObject({ session: { index: 0, progress: { restarted: true } } });
  });

  it('plays out his game move and the punishing line on a safe-move puzzle', () => {
    let state = practiceReducer(open(), { type: 'next_puzzle', id: 'p2', now: 1 });
    state = run(state, [{ type: 'puzzle', action: { type: 'lead_in_played', now: 2 } }, { type: 'puzzle', action: { type: 'skip', now: 3 } }]);
    state = run(state, [{ type: 'replay', on: true }, { type: 'replay_step' }]);
    if (state.activity.kind !== 'puzzle') throw new Error('not a puzzle');
    const shown = replayBoard(state.activity.session);
    expect(shown?.lastMove).toEqual({ from: SAFE.played!.uci.slice(0, 2), to: SAFE.played!.uci.slice(2, 4) });
    expect(canMove(state)).toBe(false);
  });

  it('starts a half-played puzzle again after a reload and keeps a finished one', () => {
    const half = run(open(), [{ type: 'puzzle', action: { type: 'lead_in_played', now: 10 } }]);
    const reloaded = practiceReducer(INITIAL_PRACTICE, { type: 'hydrate', state: half, now: 99 });
    expect(reloaded.activity).toMatchObject({ kind: 'puzzle', session: { index: 0, puzzle: { phase: 'intro' } } });
    const done = run(open(), [{ type: 'puzzle', action: { type: 'skip', now: 5 } }]);
    const kept = practiceReducer(INITIAL_PRACTICE, { type: 'hydrate', state: done, now: 99 });
    expect(kept.activity).toMatchObject({ session: { puzzle: { phase: 'skipped' } } });
  });

  it('does not call it a first try when a puzzle he got wrong is left and opened again', () => {
    const wrong = run(open(), [{ type: 'puzzle', action: { type: 'lead_in_played', now: 10 } }, move('d5c7')]);
    if (wrong.activity.kind !== 'puzzle') throw new Error('not a puzzle');
    expect(wrong.activity.session.puzzle!.mistakes).toBe(1);
    const { progress } = wrong.activity.session;
    let state = practiceReducer(INITIAL_PRACTICE, { type: 'open_set', set: SET, progress, restart: false, id: 'p2', now: 50 });
    state = run(state, [
      { type: 'puzzle', action: { type: 'lead_in_played', now: 60 } },
      move('d5e7'),
      { type: 'puzzle', action: { type: 'auto_move_played', now: 70 } },
      move('e7c8'),
    ]);
    if (state.activity.kind !== 'puzzle') throw new Error('not a puzzle');
    expect(state.activity.session.pendingAttempt).toMatchObject({ result: 'solved', first_try: false, mistakes: 1 });
    expect(state.activity.session.progress.started).toBeNull();
  });

  it('opens a finished puzzle or the next one to do, and none beyond it', () => {
    const three = { ...SET, count: 3, puzzles: [...SET.puzzles, { ...FORK, id: 'last' }] };
    let state = practiceReducer(INITIAL_PRACTICE, { type: 'open_set', set: three, progress: EMPTY_PROGRESS, restart: false, id: 'p1', now: 0 });
    state = run(state, [{ type: 'puzzle', action: { type: 'skip', now: 5 } }, { type: 'attempt_saved' }, { type: 'next_puzzle', id: 'p2', now: 6 }]);
    expect(practiceReducer(state, { type: 'open_puzzle', index: 2, id: 'p3', now: 7 })).toBe(state);
    const back = practiceReducer(state, { type: 'open_puzzle', index: 0, id: 'p3', now: 7 });
    expect(back.activity).toMatchObject({ session: { index: 0, puzzle: { phase: 'skipped' }, pendingAttempt: null } });
    expect(practiceReducer(back, { type: 'open_puzzle', index: 1, id: 'p4', now: 8 }).activity).toMatchObject({ session: { index: 1 } });
  });

  it('resumes a set at the first puzzle without a result', () => {
    const progress = { version: 1 as const, results: { [FORK.id]: { result: 'solved' as const, firstTry: true, mistakes: 0, hints: 0 } } };
    const state = practiceReducer(INITIAL_PRACTICE, { type: 'open_set', set: SET, progress, restart: false, id: 'p1', now: 0 });
    expect(state.activity).toMatchObject({ session: { index: 1 } });
  });

  it('opens a finished set on its summary with the last puzzle on the board', () => {
    const done = { ...SET, attempted: 2, solved_first_try: 1 };
    const state = practiceReducer(INITIAL_PRACTICE, { type: 'open_set', set: done, progress: EMPTY_PROGRESS, restart: false, id: 'p1', now: 0 });
    expect(state.activity).toMatchObject({ session: { index: 2, puzzle: null } });
    expect(shownFen(state)).toBe(SAFE.fen);
    expect(state.orientation).toBe(SAFE.orientation);
  });
});

test('a position from a review starts the free board there and keeps an open set to go back to', () => {
  let state = practiceReducer(INITIAL_PRACTICE, {
    type: 'open_set', set: SET, progress: EMPTY_PROGRESS, restart: false, id: 'a1', now: 0,
  });
  state = practiceReducer(state, { type: 'free_position', fen: AFTER_E4, orientation: 'black', id: 'f1' });
  expect(state.activity).toEqual({ kind: 'free', id: 'f1' });
  expect(shownFen(state)).toBe(AFTER_E4);
  expect(state.orientation).toBe('black');
  expect(state.moves).toEqual([]);
  expect(state.suspended?.set.id).toBe('set_1');
  expect(boardForCoach(state)).toMatchObject({ mode: 'free', event_id: null, start_fen: AFTER_E4, fen: AFTER_E4, moves: [] });
});

describe('what the board is about', () => {
  const set = practiceReducer(INITIAL_PRACTICE, { type: 'open_set', set: SET, progress: EMPTY_PROGRESS, restart: false, id: 'p', now: 0 });

  test('a line stops where it makes its point, and the player steps on to the rest', () => {
    let state = practiceReducer(INITIAL_PRACTICE, { type: 'board_event', event: { ...LINE, point: 1 }, id: 'l' });
    expect(atPoint(state)).toBe(false);
    state = practiceReducer(state, { type: 'autoplay_step' });
    expect(state).toMatchObject({ cursor: 1, autoplay: false });
    expect(atPoint(state)).toBe(true);
    expect(practiceReducer(state, { type: 'autoplay_step' })).toBe(state);
    state = practiceReducer(state, { type: 'step', delta: 1 });
    expect(state.cursor).toBe(2);
    expect(atPoint(state)).toBe(false);
  });

  test('it has a name for the puzzle, the coach’s caption, the place it came from, or the move number', () => {
    expect(aboutBoard(INITIAL_PRACTICE)).toBeNull();
    expect(aboutBoard(set)).toBe('Puzzle 1 of 2, Forks');
    expect(aboutBoard(practiceReducer(INITIAL_PRACTICE, { type: 'board_event', event: LINE, id: 'l' }))).toBe(LINE.caption);
    const free = { type: 'free_position', fen: AFTER_E4, orientation: 'white', id: 'f' } as const;
    expect(aboutBoard(practiceReducer(INITIAL_PRACTICE, free))).toBe('Move 1, Black to play');
    expect(aboutBoard(practiceReducer(INITIAL_PRACTICE, { ...free, label: '1.e4 against Alex' }))).toBe('1.e4 against Alex');
  });

  test('an earlier message still fits the board while its position or its puzzle is there', () => {
    const played = practiceReducer(INITIAL_PRACTICE, { type: 'move', uci: 'e2e4', now: 0 });
    expect(isOnBoard(played, { fen: START_FEN, puzzleId: null })).toBe(true);
    expect(isOnBoard(played, { fen: AFTER_E4, puzzleId: null })).toBe(true);
    expect(isOnBoard(set, { fen: START_FEN, puzzleId: null })).toBe(false);
    expect(isOnBoard(set, { fen: START_FEN, puzzleId: FORK.id })).toBe(true);
    expect(isOnBoard(played, { fen: FORK.fen, puzzleId: FORK.id })).toBe(false);
  });
});
