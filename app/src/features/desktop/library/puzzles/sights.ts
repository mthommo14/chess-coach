// What the page of puzzles puts on the board beside it: a puzzle that waits for a move, a set where it was left, or a
// brilliant move in its game.
import { api } from '@/api/client';
import type { BrilliantMove, BrilliantPage, GameReview, LevelName, PuzzleSet, PuzzleSetSummary, TrainingSetRequest } from '@/api/types';
import { loadProgress, type SetProgress } from '@/features/puzzle/setProgress';

import { openSet } from '../../drive/actions';
import { readOnce } from '../../resource';
import type { Board } from '../../store/model';
import { gameBoard, gameLoaded, pickPuzzle, setBoard, setLoaded } from '../../store/subjects';
import { waitingBoard, type Start } from '../../store/waiting';
import { newId, workspace } from '../../store/workspace';
import type { Sight } from '../sight';
import type { Idea } from './words';

/** How many puzzles a set has when nothing else is said. */
export const USUAL = 10;

/** Something of the page that is a puzzle on the board right away: pointing shows it, pressing begins it. */
export interface Ready {
  readonly id: string;
  /** Which puzzle it is, and the set that it begins. */
  readonly of: string;
  readonly board: () => Board;
}

const ready = (id: string, title: string, start: Start, makes: Exclude<TrainingSetRequest, { readonly game_id: string }> | null): Ready => ({ id, of: JSON.stringify([start.puzzle_id, makes]), board: () => waitingBoard(newId(), title, start, makes && { ...makes, title }) });

export const readySight = ({ id, of, board }: Ready): Sight => ({ id, of, boards: () => [board()] });

/** The brilliant move of the day, while nobody has begun it. */
export const todayReady = (today: NonNullable<BrilliantPage['today']>): Ready => ready('today', 'Today’s brilliant move', today, null);

export const againReady = (first: Start, due: number): Ready => ready('again', due === 1 ? 'A puzzle that comes back' : 'Puzzles that come back', first, { count: Math.min(due, 50), again: true, first: first.puzzle_id });

export const kindReady = ({ id, title, start }: Idea, kind: BrilliantMove['brilliant']['kind'], level: LevelName): Ready =>
  ready(id, title, start, { count: USUAL, brilliant: kind, level, first: start.puzzle_id });

export const ideaReady = ({ id, title, start }: Idea, theme: string): Ready => ready(id, title, start, { count: USUAL, theme, first: start.puzzle_id });

/** The brilliant moves the player missed, `count` of them. */
export const missedReady = (first: Start, count: number): Ready => ready('missed', 'From your own games', first, { count, brilliant: 'any', source: 'mine', first: first.puzzle_id });

/** A set where the player left it. */
export const setSight = (set: Pick<PuzzleSetSummary, 'id'> & Partial<Pick<PuzzleSetSummary, 'title'>>, row = set.id): Sight => ({
  id: row,
  of: set.id,
  boards: async () => {
    const [whole, progress] = [await readOnce<PuzzleSet>(`set:${set.id}`, () => api.puzzleSet(set.id)), await loadProgress(set.id)];
    return [setLoaded(setBoard(newId(), set.id, set.title ?? null), whole, progress, Date.now())];
  },
});

/** One puzzle of a set, as it stands: to be solved, or as it ended. */
export const puzzleSight = (set: PuzzleSet, progress: SetProgress, index: number): Sight => ({
  id: set.puzzles[index]!.id,
  boards: () => [pickPuzzle(setLoaded(setBoard(newId(), set.id, set.title), set, progress, Date.now()), index, Date.now())],
});

/** Opens the set at that puzzle, whichever it stands at. */
export function openPuzzleOf(set: PuzzleSet, progress: SetProgress, index: number) {
  openSet(set);
  const { subject } = workspace.onShow();
  const lay = subject.kind === 'puzzles' ? (subject.session ?? subject.resume)?.index : undefined;
  workspace.change((board) => pickPuzzle(setLoaded(board, set, progress, Date.now()), index, Date.now()));
  // What the coach offered was about the puzzle that lay there. "Why does it work?" would give this one away.
  if (lay !== undefined && lay !== index) workspace.changeThread((thread) => (thread.choices ? { ...thread, choices: null } : thread));
}

/** A brilliant move that was played, in its game. */
export const foundSight = ({ game, ply }: BrilliantMove): Sight => ({
  id: `${game.id} ${ply}`,
  of: `${game.id} ${ply}`,
  boards: async () => {
    const review = await readOnce<GameReview>(`game:${game.id}`, () => api.game(game.id));
    return [gameLoaded(gameBoard(newId(), { id: game.id, outcome: review.outcome, color: game.my_color }), review, ply)];
  },
});
