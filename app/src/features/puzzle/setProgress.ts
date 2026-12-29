// What happened to each puzzle in a set, kept on the device so a set can be left and
// resumed, and summarised at the end. The server only knows counts.
import { useEffect, useSyncExternalStore } from 'react';

import type { Puzzle, PuzzleSet, PuzzleSetSummary } from '@/api/types';
import { count, fields, flag, text } from '@/lib/check';
import { readJson, writeJson } from '@/lib/storage';

import { isResult, type Counted, type Ended } from './puzzleMachine';

export interface LocalResult extends Ended {
  readonly firstTry: boolean;
  /** When it was finished, in milliseconds. */
  readonly at?: number;
}

/** What has already happened in a puzzle that was left before it was finished. */
interface StartedPuzzle extends Counted {
  readonly id: string;
}

export interface SetProgress {
  readonly version: 1;
  readonly results: Readonly<Record<string, LocalResult>>;
  /** The puzzle left half done, so that coming back to it is not a first try. */
  readonly started?: StartedPuzzle | null;
  /**
   * Set when the player plays the set again. The server keeps counting the first round, so
   * from then on only the results on this device say how far the set has got.
   */
  readonly restarted?: boolean;
  /** The player chose a puzzle further on, so those that were passed over are still open. */
  readonly picked?: boolean;
  /** When this round began, for a set played again: a later round replaces an earlier one. */
  readonly round?: number;
}

export const progressKey = (setId: string) => `chess-coach.set.${setId}.v1`;

export const EMPTY_PROGRESS: SetProgress = { version: 1, results: {} };
export const restartedProgress = (now: number): SetProgress => ({ version: 1, results: {}, restarted: true, round: now });

// Progress already read from storage, shared by every screen that shows a set.
const cache = new Map<string, SetProgress>();
const listeners = new Set<() => void>();

function remember(setId: string, progress: SetProgress) {
  cache.set(setId, progress);
  for (const listener of listeners) listener();
}

function isLocalResult(value: unknown): boolean {
  const { result, firstTry, mistakes, hints } = fields(value);
  return isResult(result) && typeof firstTry === 'boolean' && typeof mistakes === 'number' && typeof hints === 'number';
}

function readStarted(value: unknown): StartedPuzzle | null {
  const { id, mistakes, hints, revealed, good, wrongMoves } = fields(value);
  const whole = text(id) !== null && Array.isArray(wrongMoves);
  return whole ? { id: id as string, mistakes: count(mistakes), hints: count(hints), revealed: flag(revealed), good: flag(good), wrongMoves } : null;
}

/** Progress as it comes back out of storage. A result that cannot be read is left out, and the others count. */
export function readProgress(value: unknown): SetProgress {
  const stored = fields(value);
  if (stored.version !== 1) return EMPTY_PROGRESS;
  const results = Object.fromEntries(Object.entries(fields(stored.results)).filter(([, result]) => isLocalResult(result)));
  return { version: 1, results: results as SetProgress['results'], started: readStarted(stored.started), restarted: flag(stored.restarted), round: count(stored.round), ...(flag(stored.picked) ? { picked: true } : {}) };
}

export async function loadProgress(setId: string): Promise<SetProgress> {
  const progress = readProgress(await readJson<unknown>(progressKey(setId)));
  remember(setId, progress);
  return progress;
}

/** Keeps what is known on the device and adds this: the same set can be open in another tab. */
export async function saveProgress(setId: string, progress: SetProgress): Promise<void> {
  remember(setId, progress);
  const both = mergeProgress(readProgress(await readJson<unknown>(progressKey(setId))), progress);
  remember(setId, both);
  await writeJson(progressKey(setId), both);
}

/** Two records of one set. The later round stands alone; within a round every result counts, `mine` first. */
export function mergeProgress(stored: SetProgress, mine: SetProgress): SetProgress {
  const [before, now] = [stored.round ?? 0, mine.round ?? 0];
  if (before !== now) return before > now ? stored : mine;
  return { ...mine, results: { ...stored.results, ...mine.results }, ...(stored.picked ? { picked: true } : {}) };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** This device's progress on a set, or null until it has been read from storage. */
export function useSetProgress(setId: string): SetProgress | null {
  // The snapshot is the value itself, so React (and its compiler) sees every change.
  const progress = useSyncExternalStore(subscribe, () => cache.get(setId) ?? null, () => null);
  useEffect(() => {
    if (!cache.has(setId)) void loadProgress(setId);
  }, [setId]);
  return progress;
}

/**
 * Where to resume: the first puzzle with no result on this device, after the first that has one: those before it were
 * played elsewhere. If this device has no record but the server counts attempts, skip that many in order.
 */
export function resumeIndex(set: PuzzleSet, progress: SetProgress): number {
  const known = Object.keys(progress.results).length;
  if (known === 0 && !progress.restarted) return Math.min(set.attempted, set.puzzles.length);
  const first = set.puzzles.findIndex((puzzle) => progress.results[puzzle.id]);
  const index = set.puzzles.findIndex((puzzle, at) => at > first && !progress.results[puzzle.id]);
  // Those the player passed over come at the end, and only then is the set over.
  const passed = index === -1 && progress.picked ? set.puzzles.findIndex((puzzle) => !progress.results[puzzle.id]) : index;
  return passed === -1 ? set.puzzles.length : passed;
}

/** Whether the set goes on after the puzzle at this place: to the one behind it, and from the last one to any that was passed over. */
export function goesOnAfter(index: number, { puzzles }: Pick<PuzzleSet, 'puzzles'>, { picked, results }: SetProgress): boolean {
  return index < puzzles.length - 1 || (picked === true && puzzles.some(({ id }, at) => at !== index && !results[id]));
}

/**
 * The furthest puzzle that can be opened: where the set goes on, or the one after the last that was finished. Once the
 * player has picked one, all of them.
 */
export function furthestIndex(set: PuzzleSet, progress: SetProgress): number {
  if (progress.picked) return Math.max(resumeIndex(set, progress), set.puzzles.length - 1);
  return Math.max(resumeIndex(set, progress), set.puzzles.findLastIndex((puzzle) => progress.results[puzzle.id]) + 1);
}

export type SetStatus =
  | { readonly kind: 'new'; readonly total: number }
  | { readonly kind: 'in_progress'; readonly done: number; readonly total: number; readonly firstTry: number }
  | { readonly kind: 'done'; readonly done: number; readonly total: number; readonly firstTry: number };

/**
 * How far a set has got, for the set list and the card in the chat. The server's counts
 * include other devices; once the set is played again, this device's results take over.
 */
export function setStatus(summary: PuzzleSetSummary, progress: SetProgress | null): SetStatus {
  const total = summary.count;
  const results = progress ? Object.values(progress.results) : [];
  const localFirstTry = results.filter((result) => result.result === 'solved' && result.firstTry).length;
  const done = Math.min(total, progress?.restarted ? results.length : Math.max(results.length, summary.attempted));
  const firstTry = progress?.restarted ? localFirstTry : Math.max(localFirstTry, summary.solved_first_try);
  if (done === 0) return { kind: 'new', total };
  return { kind: total > 0 && done >= total ? 'done' : 'in_progress', done, total, firstTry };
}

/** How far a set has got, in words: "Not started", "3 of 10 done, 2 first try", "Done, 6 of 10 first try". */
export function setProgressText(status: SetStatus): string {
  if (status.kind === 'new') return 'Not started';
  if (status.kind === 'done') return `Done, ${status.firstTry} of ${status.total} first try`;
  return `${status.done} of ${status.total} done, ${status.firstTry} first try`;
}

interface SetSummaryCounts {
  readonly total: number;
  readonly firstTry: number;
  readonly solvedWithHelp: number;
  /** Ended with a good move that was not the answer. */
  readonly good: number;
  readonly failed: number;
  readonly skipped: number;
  /** Puzzles counted as attempted by the server but with no result on this device. */
  readonly earlier: number;
}

export function summarise(puzzles: readonly Puzzle[], progress: SetProgress): SetSummaryCounts {
  let firstTry = 0;
  let solvedWithHelp = 0;
  let good = 0;
  let failed = 0;
  let skipped = 0;
  let earlier = 0;
  for (const puzzle of puzzles) {
    const result = progress.results[puzzle.id];
    if (!result) earlier += 1;
    else if (result.result === 'solved' && result.firstTry) firstTry += 1;
    else if (result.result === 'solved') solvedWithHelp += 1;
    else if (result.result === 'good') good += 1;
    else if (result.result === 'failed') failed += 1;
    else skipped += 1;
  }
  return { total: puzzles.length, firstTry, solvedWithHelp, good, failed, skipped, earlier };
}

/** The message "Tell the coach" sends, written the way the player would text it. The coach reads the
 * attempts itself, so the message carries only the counts. */
export function coachSummaryMessage(set: PuzzleSet, progress: SetProgress): string {
  const counts = summarise(set.puzzles, progress);
  const rest = [
    counts.solvedWithHelp > 0 ? `${counts.solvedWithHelp} with help` : null,
    counts.good > 0 ? `${counts.good} with another good move` : null,
    counts.failed > 0 ? `${counts.failed} failed` : null,
    counts.skipped > 0 ? `${counts.skipped} skipped` : null,
  ].filter((part): part is string => part !== null);
  // With no results on this device (played elsewhere), the backend's count is all there is.
  if (counts.earlier === counts.total) {
    return `Finished "${set.title}": ${set.solved_first_try} of ${set.count} first try. What should I work on next?`;
  }
  const score = `${counts.firstTry} of ${counts.total} first try${rest.length > 0 ? `, ${joinWords(rest)}` : ''}`;
  return `Finished "${set.title}": ${score}. What should I work on next?`;
}

/** "a", "a and b", "a, b and c". */
export function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/**
 * The prompt above the board. It never gives the answer away. A safe_move puzzle accepts every
 * move the engine rates close to the best, so it asks for the best move, or for one of them
 * when several count: "find a safe move" read as if any sound move would do, and it would not.
 */
export function puzzlePrompt(puzzle: Puzzle): string {
  const side = puzzle.orientation === 'white' ? 'White' : 'Black';
  switch (puzzle.flavour) {
    case 'missed_chance':
      return `${side} to move. Find the move you missed.`;
    case 'refute_mine':
      return `${side} to move. Punish the mistake.`;
    case 'safe_move':
      return puzzle.acceptable.length > 1
        ? `${side} to move. Find one of the ${puzzle.acceptable.length} best moves.`
        : `${side} to move. Find the best move.`;
    case 'library':
      return `${side} to move. Find the best move.`;
  }
}

export function puzzleSourceLabel(puzzle: Puzzle): string {
  if (puzzle.source === 'lichess') return puzzle.rating ? `Library puzzle · rated ${puzzle.rating}` : 'Library puzzle';
  // Short enough for one line on a small phone: the side switch is what matters here.
  if (puzzle.flavour === 'refute_mine') return `Your game, played as ${puzzle.game?.opponent ?? 'your opponent'}`;
  return `From your game vs ${puzzle.game?.opponent ?? 'an opponent'}`;
}
