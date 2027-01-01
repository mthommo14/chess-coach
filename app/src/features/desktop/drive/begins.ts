// What the app begins by itself when one of its own answers is pressed: puzzles, a game, a look at one of the player's
// games, reading those again. Nothing of it needs the coach.
import { api, ApiError } from '@/api/client';
import type { GameReview, PlayerDetails } from '@/api/types';
import { INITIAL_CHAT_STATE } from '@/features/chat/chatReducer';
import { changePlayer } from '@/features/players/change';
import { localId } from '@/lib/ids';

import { followJob } from '../jobs';
import { peek, provide } from '../resource';
import { COUNTS } from '../shell/first/count';
import { dayAt } from '../shell/first/from';
import { doingWords, fetchedOf, olderWords, readingItem } from '../shell/first/told';
import type { Begins, Board, Choice, Choices, Thread, Workspace } from '../store/model';
import { gameFrom } from '../store/play';
import { gameBoard, gameLoaded, setBoard } from '../store/subjects';
import { changeThread, isUntouched, openSubject, threadOf } from '../store/threads';
import { newId, workspace } from '../store/workspace';
import { nameOf, openWhenHere, openWhenMade } from './sets';
import { beginWalk, messageOf, tell, tellWords } from './walks';

/** Nothing has been done on its board, whatever was said in it. */
export const isVacant = (thread: Thread): boolean => isUntouched({ ...thread, name: null, draft: '', chat: INITIAL_CHAT_STATE, choices: null });

/** A thread with nothing in it but the app's question gives its place to what is begun with the answer. */
export function vacated(space: Workspace, id: string): Workspace {
  const thread = threadOf(space, id);
  if (!thread || !isVacant(thread) || thread.chat.sessionId !== null || thread.chat.items.some((item) => item.local === undefined)) return space;
  return changeThread(space, id, (now) => ({ ...now, chat: INITIAL_CHAT_STATE, choices: null, asked: null }));
}

const open = (thread: string, board: Board) => workspace.update((space) => openSubject(vacated(space, thread), localId('t'), [board], Date.now()));

/** Their games from an earlier day on are fetched as well. */
export async function bringOlder(since: string): Promise<void> {
  const { job } = await changePlayer({ since });
  if (job) followJob(job, 'Your older games are here');
}

/** More of their newest games are looked at. */
export async function lookAtMore(count: number): Promise<void> {
  const { job } = await changePlayer({ games_asked: count });
  if (job) followJob(job);
}

/** One of the player's games in a thread of its own, at a move of it. */
function openReview(thread: string, review: GameReview, ply: number) {
  provide(`game:${review.id}`, review);
  open(thread, gameBoard(newId(), review));
  workspace.change((board) => gameLoaded(board, review, ply));
}

/**
 * Begins what an answer stands for. When it cannot be begun, the coach says why, under the answer, and the others are
 * there again: all of them when it may work the next time, and without this one when it cannot.
 */
export async function beginIn(thread: string, choice: Choice, choices: Choices | null): Promise<void> {
  try {
    if (choice.start) await beginWalk(thread, choice.start);
    if (choice.begins) await begin(thread, choice.begins);
  } catch (error) {
    const never = error instanceof ApiError && error.code === 'bad_request';
    const options = choices?.options.filter((one) => !never || one !== choice) ?? [];
    const now = workspace.thread(thread)?.choices ?? null;
    // Unless something else has been offered since.
    const same = now === null || now.options.every(({ message }) => choices?.options.some((one) => one.message === message));
    tellWords(thread, messageOf(error), { choices: !same ? now : choices && options.length > 0 ? { ...choices, options } : null });
  }
}

async function begin(thread: string, what: Begins) {
  switch (what.kind) {
    case 'puzzles':
      return openWhenMade(() => api.makeTrainingSet(what.request), ({ id, title }) => open(thread, setBoard(newId(), id, title)));
    case 'play':
      return open(thread, { ...gameFrom(newId(), {}), opponent: what.opponent });
    case 'game':
      return openWhenHere(() => api.game(what.id), nameOf, (review) => openReview(thread, review, what.ply));
    case 'reading':
      return followJob(await api.startJob({ kind: 'first' }));
    case 'older': {
      await bringOlder(what.since);
      return tellWords(thread, olderWords(what.since, dayAt(Date.now(), peek<PlayerDetails>('player')?.time_zone)));
    }
    case 'account': {
      const player = await changePlayer({ site: what.site, username: what.username, games_asked: COUNTS[0] });
      if (player.job) followJob(player.job);
      return tell(thread, [readingItem(fetchedOf(player, player.job, dayAt(Date.now(), player.time_zone)), doingWords(player.job), false)]);
    }
    case 'nothing':
  }
}
