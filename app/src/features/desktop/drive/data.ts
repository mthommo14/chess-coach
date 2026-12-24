// What the workspace reads from the server, each under one name so that every part shares it. A null id loads nothing.
import { api } from '@/api/client';
import type { Kept, LevelName, PlayerDetails, StockfishStep, Strength, WrongMove } from '@/api/types';
import { settleAttempts } from '@/features/puzzle/attemptQueue';

import { reload, useResource } from '../resource';
import type { Board, Subject } from '../store/model';
import { rowsOf } from '../store/names';
import { failedOf, isGone } from '../store/status';
import { missOf, wantsMore } from '../store/subjects';
import { activeThread } from '../store/threads';
import { waitingOf } from '../store/waiting';
import { useWorkspace } from '../store/workspace';

const idOf = ({ subject }: Board, kind: Exclude<Subject['kind'], 'play'>): string | null => (subject.kind === kind ? subject.id : null);

/** One thing by its id. */
const useOne = <T>(kind: string, id: string | null, load: (id: string) => Promise<T>) => useResource<T>(id === null ? null : `${kind}:${id}`, () => load(id!));

// ---------- what a board is about ----------

export const useGame = (id: string | null) => useOne('game', id, api.game);
export const useReview = (board: Board) => useGame(idOf(board, 'game'));
export const useLesson = (board: Board) => useLessonOf(idOf(board, 'lesson'));
/** One that waits for its first move has no set yet. */
export const useSet = (board: Board) => useOne('set', waitingOf(board) ? null : idOf(board, 'puzzles'), api.puzzleSet);
export const useWalk = (board: Board) => useOne('walk', idOf(board, 'walk'), api.walk);
export const useAiGame = (board: Board) => useOne('ai-game', idOf(board, 'ai'), api.aiGame);
export const useNote = (id: string | null) => useOne('note', id, api.note);
export const useLessonOf = (id: string | null) => useOne('lesson', id, api.lesson);

/** Whether the server no longer has what the board is about. */
export function useGone(board: Board): boolean {
  const asked = [useReview(board), useLesson(board), useSet(board), useWalk(board), useAiGame(board)];
  return isGone(board, asked.some(({ missing }) => missing));
}

/** Why what the board is about is not on it, when it could not be read. Null when it is here, on its way or gone. */
export function useFailed(board: Board): string | null {
  const asked = [useReview(board), useLesson(board), useSet(board), useWalk(board), useAiGame(board)];
  return failedOf(board, asked.find(({ error, missing }) => error !== null && !missing)?.error ?? null);
}

/** Under which name each kind of board keeps what it is about. */
const ABOUT = { game: 'game', lesson: 'lesson', puzzles: 'set', walk: 'walk', ai: 'ai-game' } as const;

/** Asks once more for what a board is about. */
export function readAgain({ subject }: Board) {
  if (subject.kind !== 'play' && subject.kind !== 'note') reload(`${ABOUT[subject.kind]}:${subject.id}`);
}

export const missKey = ({ fen, uci }: Pick<WrongMove, 'fen' | 'uci'>) => `miss:${fen} ${uci}`;
/** What is wrong with the last try at the puzzle on the board. */
export function useMiss(board: Board) {
  const miss = missOf(board);
  return useResource(miss && missKey(miss), () => api.wrongMove(miss?.fen ?? '', miss?.uci ?? ''));
}

/** The next puzzle of a practice without an end. The server chooses it by how the ones before it went, so those go first. */
export function useMorePuzzles(board: Board) {
  const wants = wantsMore(board);
  return useResource(wants && moreKey(wants), async () => {
    await settleAttempts();
    // Read with `?.`: the compiler reads what a function given to a hook uses ahead of time, also while there is nothing wanted.
    return api.morePuzzles(wants?.set ?? '', wants?.have ?? 0);
  });
}
export const moreKey = ({ set, have }: { readonly set: string; readonly have: number }) => `more:${set} ${have}`;

// ---------- the threads ----------

/** Every thread for the list, the one used last first. */
export const useRows = () => rowsOf(useWorkspace());

/** What is typed at this place: in the thread, or on the page of the library. */
export function useDraft(): string {
  const space = useWorkspace();
  return space.library ? space.draft : activeThread(space).draft;
}

// ---------- the pages ----------

export const useSets = () => useResource('sets', () => api.puzzleSets());
export const useLessons = () => useResource('lessons', () => api.lessons());
export const useWalks = () => useResource('walks', () => api.walks());
export const useAiGames = () => useResource('ai-games', () => api.aiGames());
export const useAiPlayers = () => useResource('ai-players', () => api.aiPlayers());
export const useBrilliant = () => useResource('brilliant', () => api.brilliant());
/** A puzzle to begin with for each idea and each kind of brilliant move, at a level or at the player's own. */
export const useStarts = (level: LevelName | null) => useResource(`starts:${level ?? ''}`, () => api.trainingStarts(level));
export const useEncyclopedia = () => useResource('encyclopedia', () => api.encyclopedia());
export const useProgress = () => useResource('progress', () => api.progress());

/** What a set can be made of, and how many puzzles are due to come back. A puzzle that was solved asks for it again, like the sets. */
export const useTraining = () => useResource('sets:training', () => api.trainingOptions());

/** What the player could learn next. What was solved, learnt or played counts, so it is asked for again after those. */
export const usePath = () => useResource('path', () => api.path());

/** Who the page is about, with their level. */
export const usePlayer = () => useResource<PlayerDetails>('player', () => api.player());

/** What the coach keeps in mind about them. */
export const useKept = () => useResource<Kept>('kept', () => api.kept());

// ---------- Stockfish as an opponent ----------

/** The ten steps of its strength. */
export const useSteps = () => useResource<readonly StockfishStep[]>('steps', () => api.steps());
/** Which of them is nearest the player's own level. */
export const useStrength = () => useResource<Strength>('strength', () => api.strength());
