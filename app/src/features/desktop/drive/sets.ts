// What the server has to bring before it can open, such as a set of puzzles that it makes on a press, and what the player
// sees of it.
import { api } from '@/api/client';
import type { GameSummary, PuzzleSetSummary } from '@/api/types';

import { invalidate, provide } from '../resource';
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
