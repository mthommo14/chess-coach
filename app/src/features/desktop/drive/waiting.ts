// Makes the set that a waiting puzzle begins, and goes on with it on the same board (store/waiting.ts).
import { api } from '@/api/client';

import { invalidate, provide } from '../resource';
import { waitingBegun, waitingFailed, waitingOf } from '../store/waiting';
import { workspace } from '../store/workspace';
import { showToast } from '../toast';
import { todayBegun } from './today';
import { messageOf } from './walks';

/** The boards whose sets are being made. */
const beginning = new Set<string>();

export async function beginWaiting(id: string) {
  const board = workspace.board(id);
  const waits = board && waitingOf(board);
  if (!waits || beginning.has(id)) return;
  beginning.add(id);
  try {
    const made = await (waits.makes ? api.makeTrainingSet(waits.makes) : api.startBrilliantToday());
    const set = await api.puzzleSet(made.id);
    provide(`set:${set.id}`, set);
    if (!waits.makes) todayBegun(set.id);
    for (const kind of ['sets', 'brilliant']) invalidate(kind);
    workspace.change((now) => waitingBegun(now, set, Date.now()), id);
  } catch (error) {
    workspace.change(waitingFailed, id);
    showToast(messageOf(error), { tone: 'error' });
  } finally {
    beginning.delete(id);
  }
}
