// What the workspace reads from the server, each under one name so that every part shares it. A null id loads nothing.
import { api } from '@/api/client';
import { canFetch, useSite } from '@/api/site';
import type { Kept, LevelName, PlayerDetails, StockfishStep, Strength, WrongMove } from '@/api/types';
import { settleAttempts } from '@/features/puzzle/attemptQueue';
import { ledTo } from '@/features/puzzle/puzzleMachine';

import { aheadOfGames } from '../games';
import { setAtHand } from '../library/puzzles/words';
import { peek, prefetch, reload, settled, useResource } from '../resource';
import type { Board, LibraryView, Subject } from '../store/model';
import { rowsOf } from '../store/names';
import { failedOf, isGone } from '../store/status';
import { missOf, sessionOf, setOf, wantsMore } from '../store/subjects';
import { activeThread, boardOf } from '../store/threads';
import { waitingOf } from '../store/waiting';
import { useWorkspace, workspace } from '../store/workspace';

/** A lesson that was only asked for has none yet. */
const idOf = ({ subject }: Board, kind: Exclude<Subject['kind'], 'play'>): string | null => (subject.kind === kind ? subject.id || null : null);

/** One thing by its id. */
const useOne = <T>(kind: string, id: string | null, load: (id: string) => Promise<T>) => useResource<T>(id === null ? null : `${kind}:${id}`, () => load(id!));

// ---------- what a board is about ----------

export const useGame = (id: string | null) => useOne('game', id, api.game);
export const useReview = (board: Board) => useGame(idOf(board, 'game'));
export const useLesson = (board: Board) => useLessonOf(idOf(board, 'lesson'));
/** One that waits for its first move has no set yet. */
export const useSet = (board: Board) => useOne('set', waitingOf(board) ? null : (setOf(board)?.id ?? null), api.puzzleSet);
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
const ABOUT = { game: 'game', lesson: 'lesson', puzzles: 'set', walk: 'walk', ai: 'ai-game', note: 'note' } as const;

/** Asks once more for what a board is about. */
export function readAgain({ subject }: Board) {
  if (subject.kind !== 'play' && subject.kind !== 'note') reload(`${ABOUT[subject.kind]}:${subject.id}`);
}

export const missKey = ({ fen, uci }: Pick<WrongMove, 'fen' | 'uci'>) => `miss:${fen} ${uci}`;
/**
 * What is wrong with the last try at the puzzle on the board. It is asked for while the try is weighed, so that the reason and
 * the arrow are there when it turns out to be bad.
 */
export function useMiss(board: Board) {
  const puzzle = sessionOf(board)?.puzzle;
  const miss = missOf(board) ?? (puzzle?.phase === 'weighing' ? puzzle.other : null);
  return useResource(miss && missKey(miss), () => api.wrongMove(miss?.fen ?? '', miss?.uci ?? '', miss && puzzle ? ledTo(puzzle, miss.fen) : null));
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

/** What the pages read, by the name it is kept under. */
const LISTS = {
  sets: () => api.puzzleSets(),
  lessons: () => api.lessons(),
  walks: () => api.walks(),
  'ai-games': () => api.aiGames(),
  'ai-players': () => api.aiPlayers(),
  brilliant: () => api.brilliant(),
  encyclopedia: () => api.encyclopedia(),
  progress: () => api.progress(),
  'sets:training': () => api.trainingOptions(),
  path: () => api.path(),
  player: (): Promise<PlayerDetails> => api.player(),
  kept: (): Promise<Kept> => api.kept(),
};
type List = keyof typeof LISTS;

const startsKey = (level: LevelName | null) => `starts:${level ?? ''}`;

export const useSets = () => useResource('sets', LISTS.sets);
export const useLessons = () => useResource('lessons', LISTS.lessons);
export const useWalks = () => useResource('walks', LISTS.walks);
export const useAiGames = () => useResource('ai-games', LISTS['ai-games']);
export const useAiPlayers = () => useResource('ai-players', LISTS['ai-players']);
export const useBrilliant = () => useResource('brilliant', LISTS.brilliant);
/** A puzzle to begin with for each idea and each kind of brilliant move, at a level or at the player's own. */
export const useStarts = (level: LevelName | null) => useResource(startsKey(level), () => api.trainingStarts(level));
export const useEncyclopedia = () => useResource('encyclopedia', LISTS.encyclopedia);
export const useProgress = () => useResource('progress', LISTS.progress);

/** What a set can be made of, and how many puzzles are due to come back. A puzzle that was solved asks for it again, like the sets. */
export const useTraining = (wanted = true) => useResource(wanted ? 'sets:training' : null, LISTS['sets:training']);

/** What the player could learn next. What was solved, learnt or played counts, so it is asked for again after those. */
export const usePath = (wanted = true) => useResource(wanted ? 'path' : null, LISTS.path);

/** Waits until the server has said, by what it knows now, what comes after a set, or could not say it. */
export const nextRead = () => Promise.all((['sets:training', 'path'] as const).map((key) => settled<unknown>(key, LISTS[key])));

/** Who the page is about, with their level. */
export const usePlayer = () => useResource('player', LISTS.player);

/** Whether there is a computer that fetches their games and looks at them. */
export const useCanFetch = (): boolean => canFetch(useSite().hosted, usePlayer().data);

/** What the coach keeps in mind about them. */
export const useKept = () => useResource('kept', LISTS.kept);

// ---------- Stockfish as an opponent ----------

/** The ten steps of its strength. */
export const useSteps = () => useResource<readonly StockfishStep[]>('steps', () => api.steps());
/** Which of them is nearest the player's own level. */
export const useStrength = () => useResource<Strength>('strength', () => api.strength());

// ---------- ahead of a press ----------

/** What each page of the library reads when it opens. The games have lists of their own as well. */
const PAGES: Record<LibraryView, readonly List[]> = {
  play: ['player'],
  games: ['player'],
  puzzles: ['brilliant', 'sets:training', 'progress', 'sets'],
  lessons: ['walks', 'lessons', 'encyclopedia', 'path', 'progress', 'player'],
  ai: ['ai-games', 'ai-players'],
  encyclopedia: ['encyclopedia', 'player'],
  progress: ['progress', 'player'],
  you: ['player', 'kept'],
};

function aheadOfPage(view: LibraryView) {
  for (const key of PAGES[view]) prefetch<unknown>(key, LISTS[key]);
  aheadOfGames(view);
  if (view === 'puzzles') aheadOfPuzzles();
  // The page of progress asks by the name of the level.
  const level = view === 'progress' ? peek<PlayerDetails>('player')?.level.name : undefined;
  if (level) prefetch(startsKey(level), () => api.trainingStarts(level));
}

/** The page of puzzles shows nothing before it has these: a puzzle for every idea, and the set to go on with. */
function aheadOfPuzzles() {
  prefetch(startsKey(null), () => api.trainingStarts(null));
  prefetch('sets', LISTS.sets, (sets) => {
    const hand = setAtHand(sets);
    if (hand) readAhead(`set:${hand.id}`);
  });
}

/** What the menu of the pill draws its pictures from, and what the search in it knows. */
const MENU: readonly List[] = ['sets:training', 'brilliant', 'sets', 'walks', 'lessons', 'path', 'encyclopedia', 'progress', 'ai-games', 'player'];

function aheadOfMenu() {
  for (const key of MENU) prefetch<unknown>(key, LISTS[key]);
  aheadOfGames('games');
  aheadOfPuzzles();
}

/** Everything that is read one by one, by its kind. */
const ONES: Record<string, (id: string) => Promise<unknown>> = {
  game: (id) => api.game(id),
  lesson: (id) => api.lesson(id),
  set: (id) => api.puzzleSet(id),
  walk: (id) => api.walk(id),
  'ai-game': (id) => api.aiGame(id),
  note: (id) => api.note(id),
};

/**
 * Reads what a thing on the page leads to, before it is pressed. `name` is what it has in `data-ahead`: a page
 * ("page:games"), a thread ("thread:t_1"), the menu of the pill ("menu"), or one thing by the name it is kept under
 * ("game:g_1").
 */
export function readAhead(name: string) {
  if (name === 'menu') return aheadOfMenu();
  const kind = name.slice(0, name.indexOf(':'));
  const id = name.slice(kind.length + 1);
  if (kind === 'page') return aheadOfPage(id as LibraryView);
  if (kind !== 'thread') return ONES[kind] && prefetch(name, () => ONES[kind]!(id));
  const thread = workspace.thread(id);
  const board = thread && boardOf(thread);
  if (board && board.subject.kind !== 'play' && !waitingOf(board)) readAhead(`${ABOUT[board.subject.kind]}:${board.subject.id}`);
}
