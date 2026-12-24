// What the app begins by itself when one of its own answers is pressed: puzzles, a game, a look at one of the player's
// games, reading those again. Nothing of it needs the coach.
import { api } from '@/api/client';
import { setPlayer } from '@/api/site';
import type { GameReview } from '@/api/types';
import { INITIAL_CHAT_STATE } from '@/features/chat/chatReducer';
import { localId } from '@/lib/ids';

import { followJob } from '../jobs';
import { invalidate, provide } from '../resource';
import { doingWords, readingItem } from '../shell/first/told';
import type { Begins, Board, Thread, Workspace } from '../store/model';
import { gameFrom } from '../store/play';
import { gameBoard, gameLoaded, setBoard } from '../store/subjects';
import { changeThread, isUntouched, openSubject, threadOf } from '../store/threads';
import { newId, workspace } from '../store/workspace';
import { showToast } from '../toast';
import { messageOf, tell } from './walks';

/** Nothing has been done on its board, whatever was said in it. */
export const isVacant = (thread: Thread): boolean => isUntouched({ ...thread, name: null, draft: '', chat: INITIAL_CHAT_STATE, choices: null });

/** A thread with nothing in it but the app's question gives its place to what is begun with the answer. */
export function vacated(space: Workspace, id: string): Workspace {
  const thread = threadOf(space, id);
  if (!thread || !isVacant(thread) || thread.chat.sessionId !== null || thread.chat.items.some((item) => item.local === undefined)) return space;
  return changeThread(space, id, (now) => ({ ...now, chat: INITIAL_CHAT_STATE, choices: null, asked: null }));
}

const open = (thread: string, board: Board) => workspace.update((space) => openSubject(vacated(space, thread), localId('t'), [board], Date.now()));

/** One of the player's games in a thread of its own, at a move of it. */
export function openReview(thread: string, review: GameReview, ply: number) {
  provide(`game:${review.id}`, review);
  open(thread, gameBoard(newId(), review));
  workspace.change((board) => gameLoaded(board, review, ply));
}

/** False when it could not be begun, and then the player has been told why. */
export async function beginIn(thread: string, what: Begins): Promise<boolean> {
  try {
    switch (what.kind) {
      case 'puzzles': {
        const { id, title } = await api.makeTrainingSet(what.request);
        invalidate('sets');
        open(thread, setBoard(newId(), id, title));
        break;
      }
      case 'play':
        open(thread, { ...gameFrom(newId(), {}), opponent: what.opponent });
        break;
      case 'game':
        openReview(thread, await api.game(what.id), what.ply);
        break;
      case 'reading':
        followJob(await api.startJob({ kind: 'first' }));
        break;
      case 'account': {
        const player = await api.changePlayer({ site: what.site, username: what.username });
        provide('player', player);
        setPlayer(player);
        if (player.job) followJob(player.job);
        tell(thread, [readingItem(doingWords(player.job), false)]);
        break;
      }
      case 'nothing':
    }
    return true;
  } catch (error) {
    showToast(messageOf(error), { tone: 'error' });
    return false;
  }
}
