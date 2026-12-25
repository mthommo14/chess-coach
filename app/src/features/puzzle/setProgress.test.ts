import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Puzzle, PuzzleSet } from '@/api/types';

import fixtures from '../../../dev/fixtures/puzzles.json';

import {
  coachSummaryMessage,
  EMPTY_PROGRESS,
  puzzlePrompt,
  puzzleSourceLabel,
  furthestIndex,
  goesOnAfter,
  loadProgress,
  mergeProgress,
  restartedProgress,
  resumeIndex,
  saveProgress,
  setProgressText,
  setStatus,
  joinWords,
  summarise,
  type SetProgress,
} from './setProgress';

const PUZZLES = fixtures as unknown as Puzzle[];
const SET: PuzzleSet = {
  id: 'set_1',
  title: 'Forks and traps',
  rationale: 'Because.',
  created_at: '2026-12-20T03:15:00Z',
  count: 3,
  attempted: 0,
  solved_first_try: 0,
  puzzles: PUZZLES.slice(0, 3),
};

describe('set progress', () => {
  it('resumes at the first puzzle without a result', () => {
    expect(resumeIndex(SET, EMPTY_PROGRESS)).toBe(0);
    const progress: SetProgress = {
      version: 1,
      results: { [PUZZLES[0]!.id]: { result: 'solved', firstTry: true, mistakes: 0, hints: 0 } },
    };
    expect(resumeIndex(SET, progress)).toBe(1);
    expect(resumeIndex({ ...SET, attempted: 2 }, EMPTY_PROGRESS)).toBe(2);
  });

  it('goes on after the puzzles that were played on another device', () => {
    const third: SetProgress = {
      version: 1,
      results: { [PUZZLES[1]!.id]: { result: 'failed', firstTry: false, mistakes: 1, hints: 0 } },
    };
    expect(resumeIndex({ ...SET, attempted: 2 }, third)).toBe(2);
    expect(furthestIndex({ ...SET, attempted: 2 }, third)).toBe(2);
    expect(furthestIndex(SET, EMPTY_PROGRESS)).toBe(0);
  });

  it('comes back to the puzzles that were passed over when one further on was picked', () => {
    const done = { result: 'solved', firstTry: true, mistakes: 0, hints: 0 } as const;
    const [first, second, third] = SET.puzzles.map(({ id }) => id) as [string, string, string];
    const picked: SetProgress = { version: 1, results: { [second]: done }, picked: true };
    expect(resumeIndex(SET, picked)).toBe(2);
    expect(furthestIndex(SET, picked)).toBe(2);
    expect(furthestIndex(SET, { ...picked, results: {} })).toBe(2);
    expect(resumeIndex(SET, { ...picked, results: { [second]: done, [third]: done } })).toBe(0);
    expect(resumeIndex(SET, { ...picked, results: { [first]: done, [second]: done, [third]: done } })).toBe(3);
    // So the last one is not the end of the set while there is one of them.
    expect([{ [third]: done }, { [second]: done, [third]: done }, { [first]: done, [second]: done }].map((results) => goesOnAfter(2, SET, { ...picked, results }))).toEqual([true, true, false]);
    expect([goesOnAfter(1, SET, EMPTY_PROGRESS), goesOnAfter(2, SET, EMPTY_PROGRESS)]).toEqual([true, false]);
  });

  it('resumes a set that is being played again from this device only', () => {
    // The server still counts the first round, so it must not skip the replay to the end.
    const finished = { ...SET, attempted: 3 };
    expect(resumeIndex(finished, EMPTY_PROGRESS)).toBe(3);
    expect(resumeIndex(finished, restartedProgress(1))).toBe(0);
    const oneIn: SetProgress = {
      ...restartedProgress(1),
      results: { [PUZZLES[0]!.id]: { result: 'solved', firstTry: true, mistakes: 0, hints: 0 } },
    };
    expect(resumeIndex(finished, oneIn)).toBe(1);
  });

  it('gives the status the set list and the chat card show', () => {
    const solved = { result: 'solved', firstTry: true, mistakes: 0, hints: 0 } as const;
    const helped = { result: 'solved', firstTry: false, mistakes: 1, hints: 0 } as const;
    expect(setStatus(SET, null)).toEqual({ kind: 'new', total: 3 });
    expect(setStatus(SET, EMPTY_PROGRESS)).toEqual({ kind: 'new', total: 3 });
    // Counted by the server, for example from another device, before this device knows.
    expect(setStatus({ ...SET, attempted: 2, solved_first_try: 1 }, null)).toEqual({
      kind: 'in_progress',
      done: 2,
      total: 3,
      firstTry: 1,
    });
    // This device is ahead of the server's last summary.
    const two: SetProgress = { version: 1, results: { [PUZZLES[0]!.id]: solved, [PUZZLES[1]!.id]: helped } };
    expect(setStatus({ ...SET, attempted: 1, solved_first_try: 1 }, two)).toEqual({
      kind: 'in_progress',
      done: 2,
      total: 3,
      firstTry: 1,
    });
    expect(setStatus({ ...SET, attempted: 3, solved_first_try: 2 }, two)).toEqual({
      kind: 'done',
      done: 3,
      total: 3,
      firstTry: 2,
    });
    // Played again: only this device's new round counts.
    expect(setStatus({ ...SET, attempted: 3, solved_first_try: 2 }, restartedProgress(1))).toEqual({ kind: 'new', total: 3 });
    const replay: SetProgress = { ...restartedProgress(1), results: { [PUZZLES[0]!.id]: helped } };
    expect(setStatus({ ...SET, attempted: 3, solved_first_try: 2 }, replay)).toEqual({
      kind: 'in_progress',
      done: 1,
      total: 3,
      firstTry: 0,
    });
  });

  it('summarises and writes the message for the coach', () => {
    const progress: SetProgress = {
      version: 1,
      results: {
        [PUZZLES[0]!.id]: { result: 'solved', firstTry: true, mistakes: 0, hints: 0 },
        [PUZZLES[1]!.id]: { result: 'failed', firstTry: false, mistakes: 1, hints: 1 },
        [PUZZLES[2]!.id]: { result: 'skipped', firstTry: false, mistakes: 0, hints: 0 },
      },
    };
    expect(summarise(SET.puzzles, progress)).toEqual({ total: 3, firstTry: 1, solvedWithHelp: 0, good: 0, failed: 1, skipped: 1, earlier: 0 });
    expect(coachSummaryMessage(SET, progress)).toBe(
      'Finished "Forks and traps": 1 of 3 first try, 1 failed and 1 skipped. What should I work on next?',
    );
    const clean: SetProgress = {
      version: 1,
      results: Object.fromEntries(SET.puzzles.map((p) => [p.id, { result: 'solved', firstTry: true, mistakes: 0, hints: 0 }])),
    };
    expect(coachSummaryMessage(SET, clean)).toBe('Finished "Forks and traps": 3 of 3 first try. What should I work on next?');
    // Played on a device whose results this one does not have: the backend's count stands in.
    const elsewhere = { ...SET, attempted: 3, solved_first_try: 2 };
    expect(coachSummaryMessage(elsewhere, EMPTY_PROGRESS)).toBe(
      'Finished "Forks and traps": 2 of 3 first try. What should I work on next?',
    );
  });

  it('says how far a set has got in words', () => {
    expect(setProgressText({ kind: 'new', total: 10 })).toBe('Not started');
    expect(setProgressText({ kind: 'in_progress', done: 3, total: 10, firstTry: 2 })).toBe('3 of 10 done, 2 first try');
    expect(setProgressText({ kind: 'done', done: 10, total: 10, firstTry: 6 })).toBe('Done, 6 of 10 first try');
  });

  it('joins words the way a person writes a list', () => {
    expect(joinWords([])).toBe('');
    expect(joinWords(['a'])).toBe('a');
    expect(joinWords(['a', 'b'])).toBe('a and b');
    expect(joinWords(['a', 'b', 'c'])).toBe('a, b and c');
  });

  it('says where a puzzle comes from, and whose side a refute_mine puzzle is played from', () => {
    const refute = PUZZLES.find((puzzle) => puzzle.flavour === 'refute_mine')!;
    expect(puzzleSourceLabel(refute)).toBe(`Your game, played as ${refute.game!.opponent}`);
    const mine = PUZZLES.find((puzzle) => puzzle.flavour === 'missed_chance')!;
    expect(puzzleSourceLabel(mine)).toBe(`From your game vs ${mine.game!.opponent}`);
  });

  it('asks for the best move in a safe_move puzzle, not just a safe one', () => {
    const safe = PUZZLES.find((puzzle) => puzzle.flavour === 'safe_move')!;
    expect(puzzlePrompt({ ...safe, acceptable: safe.acceptable.slice(0, 1) })).toBe(
      `${safe.orientation === 'white' ? 'White' : 'Black'} to move. Find the best move.`,
    );
  });

  it('builds prompts from the side to move and the flavour', () => {
    expect(PUZZLES.map(puzzlePrompt)).toEqual([
      'White to move. Find the move you missed.',
      'Black to move. Punish the mistake.',
      'White to move. Find one of the 5 best moves.',
      'White to move. Punish the mistake.',
      'Black to move. Find one of the 4 best moves.',
      'White to move. Find the best move.',
      'White to move. Find the best move.',
      'Black to move. Find the best move.',
    ]);
  });
});

describe('two records of one set', () => {
  const first = PUZZLES[0]!.id;
  const second = PUZZLES[1]!.id;
  const solved = { result: 'solved', firstTry: true, mistakes: 0, hints: 0 } as const;
  const failed = { result: 'failed', firstTry: false, mistakes: 1, hints: 0 } as const;

  it('keeps what another tab finished', () => {
    const merged = mergeProgress({ version: 1, results: { [first]: solved, [second]: solved } }, { version: 1, results: { [first]: failed } });
    expect(merged.results).toEqual({ [first]: failed, [second]: solved });
  });

  it('starts over when the set is played again, and an older tab cannot bring the old round back', () => {
    const old: SetProgress = { version: 1, results: { [first]: solved } };
    const again = restartedProgress(5);
    expect(mergeProgress(old, again)).toBe(again);
    expect(mergeProgress(again, old)).toBe(again);
    expect(mergeProgress(again, restartedProgress(9)).round).toBe(9);
  });
});

describe('progress as the device kept it', () => {
  const KEY = 'chess-coach.set.set_1.v1';
  const [first, second, third] = PUZZLES.map((puzzle) => puzzle.id) as [string, string, string];
  const solved = { result: 'solved', firstTry: true, mistakes: 0, hints: 0, revealed: false, at: 5 } as const;
  const started = { id: third, mistakes: 1, hints: 0, revealed: false, good: false, wrongMoves: [] };
  const keep = (stored: unknown) => AsyncStorage.setItem(KEY, JSON.stringify(stored));

  it('comes back as it was', async () => {
    const progress: SetProgress = { version: 1, results: { [first]: solved }, started, restarted: true, round: 3, picked: true };
    await keep(progress);
    expect(await loadProgress('set_1')).toEqual(progress);
  });

  it.each([null, 'text', [], { version: 2, results: {} }, { version: 1, results: 'text' }])('is empty when it cannot be read: %j', async (stored) => {
    await keep(stored);
    const progress = await loadProgress('set_1');
    expect(progress.results).toEqual({});
    expect(setStatus(SET, progress)).toEqual({ kind: 'new', total: 3 });
  });

  it('keeps the results that are whole when one beside them is not', async () => {
    await keep({ version: 1, results: { [first]: solved, [second]: null, [third]: { result: 'won' } }, started: { id: third } });
    const progress = await loadProgress('set_1');
    expect(progress.results).toEqual({ [first]: solved });
    expect(progress.started ?? null).toBeNull();
    expect(setStatus(SET, progress)).toMatchObject({ done: 1, firstTry: 1 });
  });

  it('is not spoilt by what was there when it is saved', async () => {
    await keep({ version: 1, results: { [first]: solved, [second]: null } });
    await saveProgress('set_1', { version: 1, results: { [third]: solved } });
    expect(Object.keys((await loadProgress('set_1')).results).sort()).toEqual([first, third].sort());
  });
});
