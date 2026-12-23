// Games between AIs, followed while they are played. One owner asks the server, whoever wants to know, and what it says
// goes to every board with that game and to `useAiGame`.
import { useEffect } from 'react';

import { api, ApiError } from '@/api/client';
import type { AiGame } from '@/api/types';

import { invalidate, provide } from '../resource';
import type { Workspace } from '../store/model';
import { aiLoaded } from '../store/subjects';
import { boardOnShow } from '../store/threads';
import { useWorkspace, workspace } from '../store/workspace';

/** The game on show, and the ones that go on somewhere else. */
const SHOWN_MS = 1500;
const ELSEWHERE_MS = 15_000;

/** Puts a game as the server has it now on its boards. `anyway` also when it has fewer moves than the board. */
export function putAiGame(game: AiGame, anyway = false) {
  provide(`ai-game:${game.id}`, game);
  const { threads, look } = workspace.get();
  for (const { id, subject } of [...threads.flatMap((thread) => thread.boards), ...(look?.boards ?? [])]) {
    if (subject.kind !== 'ai' || subject.id !== game.id) continue;
    if (game.status === 'done' && subject.status !== null && subject.status !== 'done') invalidate('ai-games');
    workspace.change((board) => aiLoaded(board, game, anyway), id);
  }
}

/** The game to ask after often, and those to ask after now and then, each with a space after it. */
export function toFollow(space: Workspace): { readonly shown: string | null; readonly elsewhere: string } {
  const { subject } = boardOnShow(space);
  const shown = subject.kind === 'ai' && subject.status !== 'done' ? subject.id : null;
  const others = space.threads.flatMap((thread) => thread.boards).flatMap(({ subject: one }) => (one.kind === 'ai' && one.id !== shown && (one.status === 'playing' || one.status === 'reviewing') ? [one.id] : []));
  return { shown, elsewhere: [...new Set(others)].join(' ') };
}

/** Asks after a game again and again until told to stop, and never while nobody looks at the page. */
function follow(id: string, every: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  const ask = async () => {
    try {
      if (document.visibilityState === 'visible') putAiGame(await api.aiGame(id));
    } catch (error) {
      // A server that is away can come back; a game that does not exist cannot.
      if (error instanceof ApiError && error.code === 'not_found') over = true;
    }
    if (!over) timer = setTimeout(() => void ask(), every);
  };
  void ask();
  return () => {
    over = true;
    clearTimeout(timer);
  };
}

export function useAiFollowing() {
  const { shown, elsewhere } = toFollow(useWorkspace());
  useEffect(() => (shown ? follow(shown, SHOWN_MS) : undefined), [shown]);
  useEffect(() => {
    const all = elsewhere.split(' ').filter(Boolean).map((id) => follow(id, ELSEWHERE_MS));
    return () => all.forEach((stop) => stop());
  }, [elsewhere]);
}
