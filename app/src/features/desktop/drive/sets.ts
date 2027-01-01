// What the server has to bring before it can open, such as a set of puzzles that it makes on a press, and what the player
// sees of it.
import { api } from '@/api/client';
import type { GameSummary, PuzzleSetSummary } from '@/api/types';

import { invalidate, provide } from '../resource';
import type { Board } from '../store/model';
import { findSubject, openSubject, putBoardAfter, touch } from '../store/threads';
import { workspace } from '../store/workspace';
import { showToast } from '../toast';

/**
 * Opens what was asked for once it is here. Whoever has gone somewhere else in the meantime is told that it is ready, and
 * not pulled back to it.
 */
export async function openWhenHere<T>(bring: () => Promise<T>, name: (brought: T) => string, open: (brought: T) => void): Promise<void> {
  const { active, library, at } = workspace.get();
  const brought = await bring();
  const now = workspace.get();
  if (now.active === active && now.library === library && now.at === at) open(brought);
  else showToast(`${name(brought)} is ready`, { action: { label: 'Open', run: () => open(brought) } });
}

/**
 * The same for a board that comes into `thread`, where it was asked for while `before` was on show. It hangs there in any
 * case, and whoever has gone on since is told of it under this name.
 */
export function putWhenHere(thread: string, before: Board, board: Board, name: string) {
  workspace.update((space) => touch(putBoardAfter(space, thread, before, board), thread, Date.now()));
  const now = workspace.get();
  const isShown = now.library === null && now.active === thread && workspace.onShow().id === findSubject(now, board.subject)?.board.id;
  // Nobody misses it in a thread that was deleted meanwhile.
  if (isShown || !workspace.thread(thread)) return;
  showToast(`${name} is ready`, { action: { label: 'Open', run: () => workspace.update((space) => openSubject(space, thread, [board], Date.now())) } });
}

/** What one of the player's games is called where it is ready. */
export const nameOf = ({ opponent }: Pick<GameSummary, 'opponent'>): string => `Your game against ${opponent}`;

/** Its puzzles are there before it opens, so that no empty board comes in between. Where they do not come, its thread says so. */
async function whole(make: () => Promise<PuzzleSetSummary>): Promise<PuzzleSetSummary> {
  const set = await make();
  await api.puzzleSet(set.id).then((puzzles) => provide(`set:${set.id}`, puzzles), () => undefined);
  invalidate('sets');
  return set;
}

export const openWhenMade = (make: () => Promise<PuzzleSetSummary>, open: (set: PuzzleSetSummary) => void) => openWhenHere(() => whole(make), ({ title }) => title, open);
