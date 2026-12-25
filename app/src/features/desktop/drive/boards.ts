// What a hand does with the boards themselves: it brings the one on a page to the table, lays two beside each other, hangs
// them in another order, and puts a thread away from the edge of the table.
import { localId } from '@/lib/ids';

import type { SideOf } from '../geometry';
import * as threads from '../store/threads';
import { workspace } from '../store/workspace';
import { showToast } from '../toast';
import { bringHere } from './actions';

const { update } = workspace;

/** The small board on a page in a hand comes to the table, where it is large enough to play on, and the page gives way. */
export const bringToTable = () => update((space) => threads.takeLook(space, localId('t'), Date.now()));

/** A board of the thread lies beside the one on show, where it hangs or where a hand lays it, and is meant from then on. */
export const layBeside = (id: string, side?: SideOf) => update((space) => threads.layBeside(space, id, side));
export const putBack = (id: string) => update((space) => threads.putBack(space, id));

/** Hangs a board among those of its thread. `to` is counted without itself. */
export const hangBoard = (id: string, to: number) => update((space) => threads.moveBoard(space, id, to));

/** Hangs a thread between two others, by the numbers these hang by; null is the end of the edge. */
export function hangThread(id: string, before: number | null, after: number | null) {
  const here = bringHere(id);
  update((space) => threads.hangThread(space, here, before, after));
}

/** Takes a thread off the edge. It is still among all the boards, and hangs there again when it is used. */
export function putAway(id: string) {
  const here = bringHere(id);
  const was = workspace.thread(here)?.hangs ?? null;
  const hang = (hangs: number | null) => update((space) => threads.hangAt(space, here, hangs));
  hang(threads.PUT_AWAY);
  showToast('Put away. It is still among all boards.', { action: { label: 'Undo', run: () => hang(was) } });
}
