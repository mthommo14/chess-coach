// What the page of puzzles puts on the board beside it: a puzzle that waits for a move, a set where it was left, or a
// brilliant move in its game.
import { api } from '@/api/client';
import type { BrilliantMove, BrilliantPage, GameReview, LevelName, PuzzleSet, PuzzleSetSummary, TrainingSetRequest } from '@/api/types';
import { loadProgress } from '@/features/puzzle/setProgress';

import { peek, provide } from '../../resource';
import type { Board } from '../../store/model';
import { gameBoard, gameLoaded, setBoard, setLoaded } from '../../store/subjects';
import { waitingBoard, type Start } from '../../store/waiting';
import { newId } from '../../store/workspace';
import type { Sight } from '../sight';
import { missedStart, type Idea } from './words';

/** How many puzzles a set has when nothing else is said. */
export const USUAL = 10;

/** Something of the page that is a puzzle on the board right away: pointing shows it, pressing begins it. */
export interface Ready {
  readonly id: string;
  readonly board: () => Board;
}

const ready = (id: string, title: string, start: Start, makes: Exclude<TrainingSetRequest, { readonly game_id: string }> | null): Ready => ({ id, board: () => waitingBoard(newId(), title, start, makes && { ...makes, title }) });

export const readySight = ({ id, board }: Ready): Sight => ({ id, boards: () => [board()] });

/** The brilliant move of the day, while nobody has begun it. */
export const todayReady = (today: NonNullable<BrilliantPage['today']>): Ready => ready('today', 'Today’s brilliant move', today, null);

export const againReady = (first: Start, due: number): Ready => ready('again', due === 1 ? 'A puzzle that comes back' : 'Puzzles that come back', first, { count: Math.min(due, 50), again: true, first: first.puzzle_id });

export const kindReady = ({ id, title, start }: Idea, kind: BrilliantMove['brilliant']['kind'], level: LevelName): Ready =>
  ready(id, title, start, { count: USUAL, brilliant: kind, level, first: start.puzzle_id });

export const ideaReady = ({ id, title, start }: Idea, theme: string): Ready => ready(id, title, start, { count: USUAL, theme, first: start.puzzle_id });

/** The newest brilliant move the player missed that is a puzzle. */
export function missedReady(moves: readonly BrilliantMove[]): (Ready & { readonly start: Start; readonly move: BrilliantMove }) | null {
  for (const move of moves) {
    const start = missedStart(move);
    if (start) return { ...ready('missed', 'From your own games', start, { count: USUAL, brilliant: 'any', source: 'mine', first: start.puzzle_id }), start, move };
  }
  return null;
}

async function read<T>(key: string, load: () => Promise<T>): Promise<T> {
  const known = peek<T>(key);
  if (known) return known;
  const data = await load();
  provide(key, data);
  return data;
}

/** A set where the player left it. */
export const setSight = (set: Pick<PuzzleSetSummary, 'id'> & Partial<Pick<PuzzleSetSummary, 'title'>>, row = set.id): Sight => ({
  id: row,
  boards: async () => {
    const [whole, progress] = [await read<PuzzleSet>(`set:${set.id}`, () => api.puzzleSet(set.id)), await loadProgress(set.id)];
    return [setLoaded(setBoard(newId(), set.id, set.title ?? null), whole, progress, Date.now())];
  },
});

/** A brilliant move that was played, in its game. */
export const foundSight = ({ game, ply }: BrilliantMove): Sight => ({
  id: `${game.id} ${ply}`,
  boards: async () => {
    const review = await read<GameReview>(`game:${game.id}`, () => api.game(game.id));
    return [gameLoaded(gameBoard(newId(), { id: game.id, time_class: review.time_class, outcome: review.outcome, color: game.my_color }), review, ply)];
  },
});
