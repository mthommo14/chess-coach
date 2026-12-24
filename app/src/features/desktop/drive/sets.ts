// A set of puzzles that the server makes on a press, and what the player sees of it.
import { api } from '@/api/client';
import type { PuzzleSetSummary } from '@/api/types';

import { invalidate, provide } from '../resource';
import { workspace } from '../store/workspace';
import { showToast } from '../toast';

/**
 * Opens a set once it is made. Whoever has gone somewhere else in the meantime is told that it is ready, and not pulled
 * back to it.
 */
export async function openWhenMade(make: () => Promise<PuzzleSetSummary>, open: (set: PuzzleSetSummary) => void): Promise<void> {
  const { active, library } = workspace.get();
  const set = await make();
  // Its puzzles are there before it opens, so that no empty board comes in between. Where they do not come, its thread says so.
  await api.puzzleSet(set.id).then((whole) => provide(`set:${set.id}`, whole), () => undefined);
  invalidate('sets');
  const now = workspace.get();
  if (now.active === active && now.library === library) open(set);
  else showToast(`${set.title} is ready`, { action: { label: 'Open', run: () => open(set) } });
}
