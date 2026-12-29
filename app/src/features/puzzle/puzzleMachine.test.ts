import type { Puzzle } from '@/api/types';

import fixtures from '../../../dev/fixtures/puzzles.json';

import {
  attemptPayload,
  createPuzzleState,
  expectedMove,
  isFirstTry,
  ledTo,
  ownOf,
  playUci,
  puzzleReducer,
  restoreFinished,
  type PuzzleAction,
  type PuzzleState,
} from './puzzleMachine';
import { goodName } from './worth';

const PUZZLES = fixtures as unknown as Puzzle[];
const byId = (id: string) => PUZZLES.find((puzzle) => puzzle.id === id)!;

const FORK = byId('mine:143211223344:21:missed_chance'); // Ne7+ Kh8 Nxc8
const PROMOTION = byId('lichess:01K7p'); // Rc8+ Rxc8 bxc8=Q#
const SAFE = byId('mine:151177889900:6:safe_move'); // any of Nxd4, O-O, c3, Nc3, d3
const BLACK_ONE_MOVER = byId('mine:151177889900:7:refute_mine'); // ...Qg5

/** Two rooks, two mates: Rd8# is the listed solution and Ra8# is also mate. */
const TWO_MATES: Puzzle = {
  ...FORK,
  id: 'test:two-mates',
  fen: '6k1/5ppp/8/8/8/8/5PPP/R2R2K1 w - - 0 1',
  lead_in: null,
  fen_before_lead_in: null,
  solution: [{ uci: 'd1d8', san: 'Rd8#' }],
};

function run(state: PuzzleState, actions: readonly PuzzleAction[]): PuzzleState {
  return actions.reduce(puzzleReducer, state);
}

function opened(puzzle: Puzzle, now = 1000): PuzzleState {
  const state = createPuzzleState(puzzle, now);
  return state.phase === 'intro' ? puzzleReducer(state, { type: 'lead_in_played', now: now + 500 }) : state;
}

describe('puzzle state machine', () => {
  it('opens on the position before the lead-in, then plays it', () => {
    const intro = createPuzzleState(FORK, 1000);
    expect(intro.phase).toBe('intro');
    expect(intro.fen).toBe(FORK.fen_before_lead_in);
    const solving = puzzleReducer(intro, { type: 'lead_in_played', now: 1500 });
    expect(solving).toMatchObject({ phase: 'solving', fen: FORK.fen, lastMove: { from: 'd8', to: 'c8' }, startedAt: 1500 });
  });

  it('knows which move of the other side each question came from', () => {
    const first = opened(FORK);
    const lead = { lead_in: FORK.lead_in!.uci, fen_before_lead_in: FORK.fen_before_lead_in };
    expect(ledTo(first, FORK.fen)).toEqual(lead);
    // Also while a wrong move stands on the board, and for the question after their reply.
    const refuted = run(first, [{ type: 'move', uci: 'd5f6', now: 2000, weigh: true }, { type: 'weighed', chances: { before: 90, best: 90, after: 20 }, now: 2100 }]);
    expect(refuted.phase).toBe('refuted');
    expect(ledTo(refuted, FORK.fen)).toEqual(lead);
    const later = run(first, [{ type: 'move', uci: 'd5e7', now: 3000 }, { type: 'auto_move_played', now: 3400 }]);
    expect(ledTo(later, later.fen)).toEqual({ lead_in: 'g8h8', fen_before_lead_in: playUci(FORK.fen, 'd5e7')!.fen });
    expect(ledTo(opened(TWO_MATES), TWO_MATES.fen)).toBeNull();
  });

  it('plays a multi-move tactic: correct move, opponent reply, final move', () => {
    let state = opened(FORK);
    state = puzzleReducer(state, { type: 'move', uci: 'd5e7', now: 3000 });
    expect(state.phase).toBe('replying');
    expect(state.queue).toEqual([{ uci: 'g8h8', san: 'Kh8' }]);
    state = puzzleReducer(state, { type: 'auto_move_played', now: 3400 });
    expect(state).toMatchObject({ phase: 'solving', ply: 2, lastMove: { from: 'g8', to: 'h8' } });
    state = puzzleReducer(state, { type: 'move', uci: 'e7c8', now: 5000 });
    expect(state.phase).toBe('solved');
    expect(attemptPayload(state, 'set_1')).toEqual({
      id: expect.stringContaining(FORK.id),
      set_id: 'set_1',
      puzzle_id: FORK.id,
      result: 'solved',
      first_try: true,
      mistakes: 0,
      hints: 0,
      ms: 3500,
    });
  });

  it('counts a wrong move as a mistake, keeps the position and lets the solver retry', () => {
    const start = opened(FORK);
    const wrong = puzzleReducer(start, { type: 'move', uci: 'c2c3', now: 2500 });
    expect(wrong).toMatchObject({ phase: 'solving', fen: start.fen, mistakes: 1, wrongCount: 1 });
    const solved = run(wrong, [
      { type: 'move', uci: 'd5e7', now: 3000 },
      { type: 'auto_move_played', now: 3400 },
      { type: 'move', uci: 'e7c8', now: 4000 },
    ]);
    expect(attemptPayload(solved, 'set_1')).toMatchObject({ result: 'solved', first_try: false, mistakes: 1, hints: 0 });
  });

  it('accepts a different move that gives checkmate', () => {
    const state = puzzleReducer(opened(TWO_MATES), { type: 'move', uci: 'a1a8', now: 2000 });
    expect(state.phase).toBe('solved');
    expect(attemptPayload(state, null)).toMatchObject({ set_id: null, result: 'solved', first_try: true });
  });

  it('solves a safe_move puzzle with any acceptable move and rejects others', () => {
    for (const uci of ['f3d4', 'e1g1', 'd2d3']) {
      expect(puzzleReducer(opened(SAFE), { type: 'move', uci, now: 2000 }).phase).toBe('solved');
    }
    const wrong = puzzleReducer(opened(SAFE), { type: 'move', uci: 'f3e5', now: 2000 });
    expect(wrong).toMatchObject({ phase: 'solving', mistakes: 1 });
  });

  it('handles a promotion: the right piece solves it, a wrong piece is a mistake', () => {
    const afterReply = run(opened(PROMOTION), [
      { type: 'move', uci: 'c1c8', now: 2000 },
      { type: 'auto_move_played', now: 2400 },
    ]);
    const knight = puzzleReducer(afterReply, { type: 'move', uci: 'b7c8n', now: 3000 });
    expect(knight).toMatchObject({ phase: 'solving', mistakes: 1 });
    const queen = puzzleReducer(knight, { type: 'move', uci: 'b7c8q', now: 3500 });
    expect(queen.phase).toBe('solved');
    expect(queen.fen.startsWith('2Q4k')).toBe(true);
  });

  it('shows a hint on the piece to move and counts it once', () => {
    const hinted = run(opened(FORK), [{ type: 'hint' }, { type: 'hint' }]);
    expect(hinted).toMatchObject({ hints: 1, hintSquare: 'd5' });
    expect(expectedMove(hinted)?.uci).toBe('d5e7');
    const solved = run(hinted, [
      { type: 'move', uci: 'd5e7', now: 3000 },
      { type: 'auto_move_played', now: 3400 },
      { type: 'move', uci: 'e7c8', now: 4000 },
    ]);
    expect(attemptPayload(solved, 'set_1')).toMatchObject({ result: 'solved', first_try: false, hints: 1 });
    expect(run(opened(SAFE), [{ type: 'hint' }]).hintSquare).toBe('f3');
  });

  it('counts a clue in words once for each move, and marks the piece after it', () => {
    const clued = run(opened(SAFE), [{ type: 'clue' }, { type: 'clue' }]);
    expect(clued).toMatchObject({ hints: 1, clued: true, hintSquare: null });
    expect(run(clued, [{ type: 'hint' }, { type: 'clue' }])).toMatchObject({ hints: 2, hintSquare: 'f3' });
  });

  it('is not solved the first time when the coach has shown the answer', () => {
    const told = run(opened(SAFE), [{ type: 'told' }]);
    expect(told).toMatchObject({ phase: 'solving', revealed: true });
    const after = run(told, [{ type: 'move', uci: SAFE.acceptable[0]!.uci, now: 9000 }]);
    expect(after.phase).toBe('solved');
    expect(isFirstTry(after)).toBe(false);
  });

  it('reveals the solution by playing the rest out, and the puzzle fails', () => {
    let state = run(opened(FORK), [{ type: 'move', uci: 'd5e7', now: 2000 }, { type: 'reveal', now: 2100 }]);
    expect(state).toMatchObject({ phase: 'revealing', revealed: true });
    expect(state.queue.map((move) => move.san)).toEqual(['Kh8', 'Nxc8']);
    state = run(state, [
      { type: 'auto_move_played', now: 2700 },
      { type: 'auto_move_played', now: 3300 },
    ]);
    expect(state.phase).toBe('failed');
    expect(attemptPayload(state, 'set_1')).toMatchObject({ result: 'failed', first_try: false, ms: 1800 });
    const safeRevealed = run(opened(SAFE), [{ type: 'reveal', now: 2000 }, { type: 'auto_move_played', now: 2600 }]);
    expect(safeRevealed).toMatchObject({ phase: 'failed', lastMove: { from: 'f3', to: 'd4' } });
  });

  it('skips, recording the time since the puzzle started', () => {
    const skipped = puzzleReducer(opened(BLACK_ONE_MOVER, 1000), { type: 'skip', now: 4000 });
    expect(skipped.phase).toBe('skipped');
    expect(attemptPayload(skipped, 'set_1')).toEqual({
      id: expect.stringContaining(BLACK_ONE_MOVER.id),
      set_id: 'set_1',
      puzzle_id: BLACK_ONE_MOVER.id,
      result: 'skipped',
      first_try: false,
      mistakes: 0,
      hints: 0,
      ms: 2500,
    });
    expect(puzzleReducer(skipped, { type: 'move', uci: 'd8g5', now: 5000 })).toBe(skipped);
  });

  it('says a day at most for a puzzle that stood on the board for longer, because the server refuses more', () => {
    const later = 1500 + 25 * 3_600_000;
    const solved = puzzleReducer(opened(TWO_MATES), { type: 'move', uci: 'd1d8', now: later });
    expect(attemptPayload(solved, 'set_1')).toMatchObject({ result: 'solved', ms: 86_400_000 });
  });

  it('has no attempt payload before the puzzle is finished', () => {
    expect(attemptPayload(opened(FORK), 'set_1')).toBeNull();
  });

  it('plays a Black-to-move one-mover', () => {
    const state = puzzleReducer(opened(BLACK_ONE_MOVER), { type: 'move', uci: 'd8g5', now: 3000 });
    expect(state.phase).toBe('solved');
  });

  it('keeps every move on the board with who played it, and his wrong tries apart', () => {
    let state = opened(FORK);
    state = puzzleReducer(state, { type: 'move', uci: 'd5f6', now: 2000 }); // not the move
    state = puzzleReducer(state, { type: 'move', uci: 'd5e7', now: 3000 });
    state = puzzleReducer(state, { type: 'auto_move_played', now: 3400 });
    expect(state.startFen).toBe(FORK.fen_before_lead_in);
    expect(state.played.map((move) => [move.san, move.by])).toEqual([
      ['Qc8', 'puzzle'],
      ['Ne7+', 'me'],
      ['Kh8', 'puzzle'],
    ]);
    expect(state.played[2]!.fen).toBe(state.fen);
    expect(state.wrongMoves).toEqual([{ fen: FORK.fen, uci: 'd5f6', san: 'Nxf6+' }]);
  });

  it('counts a shown solution as played by the puzzle', () => {
    let state = puzzleReducer(opened(FORK), { type: 'reveal', now: 2000 });
    state = run(state, [
      { type: 'auto_move_played', now: 2700 },
      { type: 'auto_move_played', now: 3400 },
      { type: 'auto_move_played', now: 4100 },
    ]);
    expect(state.phase).toBe('failed');
    expect(state.played.slice(1).map((move) => move.by)).toEqual(['puzzle', 'puzzle', 'puzzle']);
  });

  it('rebuilds a finished puzzle from the result kept on the device', () => {
    const solved = restoreFinished(FORK, { result: 'solved', mistakes: 1, hints: 0 }, 9000);
    expect(solved).toMatchObject({ phase: 'solved', mistakes: 1, revealed: false, ply: 3 });
    expect(solved.played.map((move) => move.by)).toEqual(['puzzle', 'me', 'puzzle', 'me']);
    const failed = restoreFinished(FORK, { result: 'failed', mistakes: 0, hints: 1 }, 9000);
    expect(failed).toMatchObject({ phase: 'failed', revealed: true, hints: 1 });
    expect(failed.played[1]!.by).toBe('puzzle');
    const skipped = restoreFinished(SAFE, { result: 'skipped', mistakes: 0, hints: 0 }, 9000);
    expect(skipped).toMatchObject({ phase: 'skipped', fen: SAFE.fen });
  });
});

describe('a move that is not the answer, where its worth can be found out', () => {
  const tried = (puzzle: Puzzle, uci: string) => puzzleReducer(opened(puzzle), { type: 'move', uci, now: 2000, weigh: true });
  const weighed = (state: PuzzleState, before: number, best: number, after: number) => puzzleReducer(state, { type: 'weighed', chances: { before, best, after }, now: 3000 });
  const good = () => weighed(tried(FORK, 'd5f6'), 52, 84, 71);

  it('stands on the board until its worth is known, and counts for nothing yet', () => {
    const state = tried(FORK, 'd5f6');
    expect(state).toMatchObject({ phase: 'weighing', mistakes: 0, ply: 0, lastMove: { from: 'd5', to: 'f6' }, other: { fen: FORK.fen, uci: 'd5f6', san: 'Nxf6+' } });
    expect(state.played.at(-1)).toMatchObject({ san: 'Nxf6+', by: 'me', fen: state.fen });
    expect(attemptPayload(state, 'set_1')).toBeNull();
    expect(puzzleReducer(state, { type: 'move', uci: 'g7f6', now: 2100, weigh: true })).toBe(state);
  });

  it('is not needed for the answer, nor for checkmate', () => {
    expect(tried(FORK, 'd5e7').phase).toBe('replying');
    expect(tried(SAFE, 'e1g1').phase).toBe('solved');
    expect(tried(TWO_MATES, 'a1a8').phase).toBe('solved');
  });

  it('solves the puzzle when it is as good as the answer', () => {
    const state = weighed(tried(FORK, 'd5f6'), 52, 84, 82);
    expect(state).toMatchObject({ phase: 'solved', other: { uci: 'd5f6', chances: { after: 82 } } });
    expect(attemptPayload(state, 'set_1')).toMatchObject({ result: 'solved', first_try: true, mistakes: 0 });
  });

  it('leaves the choice when it is a good one, and ends neither solved nor failed when that is enough', () => {
    const state = good();
    expect(state).toMatchObject({ phase: 'choosing', mistakes: 0, other: { chances: { before: 52, best: 84, after: 71 } } });
    expect(attemptPayload(state, 'set_1')).toBeNull();
    const kept = puzzleReducer(state, { type: 'keep', now: 4000 });
    expect(kept).toMatchObject({ phase: 'good', fen: state.fen });
    expect(attemptPayload(kept, 'set_1')).toMatchObject({ result: 'good', first_try: false, mistakes: 0, ms: 2500 });
    // Whoever goes on to the next puzzle has left it at that too.
    expect(puzzleReducer(state, { type: 'skip', now: 4000 })).toEqual(kept);
  });

  it('gets the numbers of a longer look once, and stays what it was called', () => {
    const rough = puzzleReducer(tried(FORK, 'd5f6'), { type: 'weighed', chances: { before: 52, best: 84, after: 57, rough: true }, now: 3000 });
    const full = { before: 53, best: 80, after: 46 };
    const state = puzzleReducer(rough, { type: 'numbered', chances: full });
    expect(state).toMatchObject({ phase: 'choosing', mistakes: 0, good: true });
    expect(state.other!.chances).toEqual({ ...full, called: 'Good move' });
    expect(goodName(state.other!.chances)).toBe('Good move');
    // Those stand, and a move whose first numbers were the full ones never gets others.
    expect(puzzleReducer(state, { type: 'numbered', chances: { ...full, after: 20 } })).toBe(state);
    expect(puzzleReducer(good(), { type: 'numbered', chances: full })).toEqual(good());
    // Who has gone on from it by then is told no numbers.
    const kept = puzzleReducer(rough, { type: 'keep', now: 3100 });
    expect(puzzleReducer(kept, { type: 'numbered', chances: full })).toBe(kept);
  });

  it('is taken back to look for the better one, which counts as no mistake', () => {
    const again = puzzleReducer(good(), { type: 'better' });
    expect(again).toMatchObject({ phase: 'solving', fen: FORK.fen, mistakes: 0, wrongMoves: [], lastMove: { from: 'd8', to: 'c8' }, other: { uci: 'd5f6' } });
    const solved = run(again, [
      { type: 'move', uci: 'd5e7', now: 5000, weigh: true },
      { type: 'auto_move_played', now: 5400 },
      { type: 'move', uci: 'e7c8', now: 6000, weigh: true },
    ]);
    expect(solved.other).toBeNull();
    expect(attemptPayload(solved, 'set_1')).toMatchObject({ result: 'solved', first_try: true });
  });

  it('did not fail once a good move was found, also when the better one is shown or passed over', () => {
    const again = puzzleReducer(good(), { type: 'better' });
    const shown = run(again, [{ type: 'reveal', now: 5000 }, { type: 'auto_move_played', now: 5500 }, { type: 'auto_move_played', now: 6000 }, { type: 'auto_move_played', now: 6500 }]);
    expect(shown.phase).toBe('failed');
    expect(attemptPayload(shown, 'set_1')).toMatchObject({ result: 'good', first_try: false });
    expect(attemptPayload(puzzleReducer(again, { type: 'skip', now: 5000 }), 'set_1')).toMatchObject({ result: 'good' });
  });

  it('stands for a moment when it gives away what there was, with what it did, and goes back', () => {
    const chances = { before: 52, best: 84, after: 24 };
    const state = puzzleReducer(tried(FORK, 'd5f6'), { type: 'weighed', chances, reply: 'g7f6', now: 3000 });
    const wrong = { fen: FORK.fen, uci: 'd5f6', san: 'Nxf6+', chances, reply: 'g7f6' };
    expect(state).toMatchObject({ phase: 'refuted', mistakes: 1, wrongCount: 1, good: false, other: wrong, wrongMoves: [wrong] });
    expect(state.played.at(-1)?.uci).toBe('d5f6');
    expect(puzzleReducer(state, { type: 'taken_back' })).toMatchObject({ phase: 'solving', fen: FORK.fen, mistakes: 1, other: null, lastMove: { from: 'd8', to: 'c8' } });
  });

  it('is wrong like any other when nobody could find out what it does', () => {
    const state = run(tried(FORK, 'd5f6'), [{ type: 'weighed', chances: null, now: 3000 }, { type: 'taken_back' }]);
    expect(state).toMatchObject({ phase: 'solving', mistakes: 1, wrongCount: 1 });
    expect(state.wrongMoves).toEqual([{ fen: FORK.fen, uci: 'd5f6', san: 'Nxf6+' }]);
  });

  it('is off the board before the answer is shown or the puzzle is passed over', () => {
    const shown = puzzleReducer(tried(FORK, 'd5f6'), { type: 'reveal', now: 2500 });
    expect(shown).toMatchObject({ phase: 'revealing', fen: FORK.fen });
    expect(shown.played).toHaveLength(1);
    expect(puzzleReducer(tried(FORK, 'd5f6'), { type: 'skip', now: 2500 })).toMatchObject({ phase: 'skipped', fen: FORK.fen });
  });

  it('is on the board again when the finished puzzle is rebuilt', () => {
    const start = run(opened(FORK), [{ type: 'move', uci: 'd5e7', now: 2000, weigh: true }, { type: 'auto_move_played', now: 2400 }, { type: 'move', uci: 'e7f5', now: 3000, weigh: true }]);
    for (const [after, phase] of [[71, 'good'], [83, 'solved']] as const) {
      const ended = run(start, [{ type: 'weighed', chances: { before: 52, best: 84, after }, now: 3500 }, { type: 'keep', now: 4000 }]);
      expect(ended.phase).toBe(phase);
      expect(ownOf(ended)).toEqual({ ply: 2, uci: 'e7f5', chances: { before: 52, best: 84, after } });
      const again = restoreFinished(FORK, { result: attemptPayload(ended, null)!.result, mistakes: 0, hints: 0, revealed: false, own: ownOf(ended)! }, 9000);
      expect(again).toMatchObject({ phase, fen: ended.fen, played: ended.played, other: ended.other, ply: 2, good: phase === 'good' });
    }
    // The better one was looked for in vain.
    expect(restoreFinished(FORK, { result: 'good', mistakes: 1, hints: 0 }, 9000)).toMatchObject({ phase: 'skipped', good: true, fen: FORK.fen });
  });
});
